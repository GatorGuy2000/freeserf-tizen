/*
 * freeserf.cc - Main program source.
 *
 * Copyright (C) 2013-2018  Jon Lund Steffensen <jonlst@gmail.com>
 *
 * This file is part of freeserf.
 *
 * freeserf is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * freeserf is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with freeserf.  If not, see <http://www.gnu.org/licenses/>.
 */

#include "src/freeserf.h"

#include <SDL.h>

#include <list>
#include <string>
#include <iostream>

#include "src/log.h"
#include "src/version.h"
#include "src/data.h"
#include "src/audio.h"
#include "src/gfx.h"
#include "src/interface.h"
#include "src/settings.h"
#include "src/game-manager.h"
#include "src/command_line.h"
#include "src/translation.h"

// ============================================================================
// EMSCRIPTEN / WEBASSEMBLY SUPPORT
// ============================================================================
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <fstream>
#include "src/savegame.h"
#include "src/data-source-dos.h"

// Static context for main loop - needed for emscripten_set_main_loop
static EventLoop *g_event_loop = nullptr;
static Interface *g_interface = nullptr;
static bool g_game_running = true;

// The browser stages files in MEMFS before committing changes to IndexedDB.
static const char kWebSaveStage[] = "/tmp/freeserf-web.save";

extern "C" {
EMSCRIPTEN_KEEPALIVE int freeserf_web_check_original() {
  // Use the same archive loader as main(), without touching the live game.
  try {
    DataSourceDOS original("/tmp/freeserf-original.pa");
    return original.load() ? 1 : 0;
  } catch (...) {
    return -1;
  }
}

EMSCRIPTEN_KEEPALIVE void freeserf_web_reset_keyboard() {
  SDL_ResetKeyboard();
}

EMSCRIPTEN_KEEPALIVE int freeserf_web_save() {
  if (!g_interface || !g_interface->can_save_current_game()) return 0;
  return GameStore::get_instance().save(kWebSaveStage,
                                        g_interface->get_game().get());
}

EMSCRIPTEN_KEEPALIVE int freeserf_web_read_save(int activate) {
  if (activate && !g_interface) return 0;
  std::ifstream input(kWebSaveStage);
  auto game = std::make_shared<Game>();
  if (!input || !GameStore::get_instance().read(&input, game.get()) ||
      !game->get_player(0)) return 0;
  if (activate) {
    g_interface->prepare_for_web_load();
    GameManager::get_instance().activate_loaded_game(game);
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE void freeserf_web_menu_scale(int percent) {
  if (g_interface && percent >= 75 && percent <= 175) {
    g_interface->set_menu_scale(percent / 100.f);
  }
}
}

// One iteration of the game loop
void main_loop_iteration() {
  if (!g_game_running || !g_event_loop) {
    Log::Info["main"] << "Stopping game loop...";
    if (g_interface && g_event_loop) {
      g_event_loop->del_handler(g_interface);
    }
    emscripten_cancel_main_loop();
    return;
  }

  // Run one iteration of the event loop
  g_event_loop->run_iteration();
  static bool web_ready = false;
  if (!web_ready) {
    web_ready = true;
    EM_ASM({ if (Module.onGameReady) Module.onGameReady(); });
  }
}
#endif
// ============================================================================

int
main(int argc, char *argv[]) {
  std::list<std::string> data_dirs;
  std::string save_file;

  unsigned int screen_width = 0;
  unsigned int screen_height = 0;
  bool fullscreen = false;

  CommandLine command_line;
  command_line.add_option('d', "Set Debug output level")
                .add_parameter("NUM", [](std::istream& s) {
                  int d;
                  s >> d;
                  if (d >= 0 && d < Log::LevelMax) {
                    Log::set_level(static_cast<Log::Level>(d));
                  }
                  return true;
                });
  command_line.add_option('f', "Run in Fullscreen mode",
                          [&fullscreen](){ fullscreen = true; });
  command_line.add_option('g', "Use specified data directory (may be "
                               "given more than once)")
                .add_parameter("DATA-PATH", [&data_dirs](std::istream& s) {
                  std::string data_dir;
                  std::getline(s, data_dir);
                  data_dirs.push_back(data_dir);
                  return true;
                });
  command_line.add_option('h', "Show this help text", [&command_line](){
                  command_line.show_help();
                  exit(EXIT_SUCCESS);
                });
  command_line.add_option('l', "Load saved game")
                .add_parameter("FILE", [&save_file](std::istream& s) {
                  std::getline(s, save_file);
                  return true;
                });
  command_line.add_option('r', "Set display resolution (e.g. 800x600)")
                .add_parameter("RES",
                              [&screen_width, &screen_height](std::istream& s) {
                  s >> screen_width;
                  char c; s >> c;
                  s >> screen_height;
                  return true;
                });
  command_line.set_comment("Please report bugs to <" PACKAGE_BUGREPORT ">");
  if (!command_line.process(argc, argv)) {
    return EXIT_FAILURE;
  }

  Log::Info["main"] << "freeserf " << FREESERF_VERSION;

  /* Settings of the last run; the language already for the messages. */
  Settings &settings = Settings::get_instance();
  settings.load();
  Translation::get_instance().set_language(
    settings.get("advanced", "language", std::string()));

  Data &data = Data::get_instance();
  if (!data.load(data_dirs)) {
    Log::Error["main"] << "Could not load game data.";
#ifndef __EMSCRIPTEN__
    /* Without the data there is no font to show it in the game. */
    std::string message = _("Could not find the game data.\n\n"
                            "Copy the data file of the original game "
                            "(SPAE.PA, SPAD.PA, SPAF.PA or SPAU.PA) into "
                            "the FreeSerf data directory, or give its "
                            "directory with -g DATA-PATH.");
    SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "FreeSerf",
                             message.c_str(), nullptr);
#endif
    return EXIT_FAILURE;
  }

  Log::Info["main"] << "Initialize graphics...";

#ifdef __EMSCRIPTEN__
  // The browser recognizes touch gestures and sends them separately.
  if (EM_ASM_INT({ return !!Module.onGameReady; })) {
    SDL_SetHint(SDL_HINT_TOUCH_MOUSE_EVENTS, "0");
    // SDL cancels browser keyboard defaults. Keep all three of its
    // listeners (keydown, keyup and keypress) on the game surface.
    SDL_SetHint(SDL_HINT_EMSCRIPTEN_KEYBOARD_ELEMENT, "#canvas");
  }
#endif
  Graphics &gfx = Graphics::get_instance();

  /* TODO move to right place */
  try {
    Audio &audio = Audio::get_instance();
    Audio::PPlayer player = audio.get_music_player();
    if (player) {
      Audio::PTrack t = player->play_track(Audio::TypeMidiTrack0);
    }
  } catch (const ExceptionFreeserf &e) {
    /* Audio is optional - the game must still start without it. */
    Log::Error["main"] << "Audio initialization failed: " << e.what();
  }

  GameManager &game_manager = GameManager::get_instance();

  /* Either load a save game if specified or
     start a new game. */
  if (!save_file.empty()) {
    if (!game_manager.load_game(save_file)) {
      return EXIT_FAILURE;
    }
  } else {
    if (!game_manager.start_random_game()) {
      return EXIT_FAILURE;
    }
  }

  /* Initialize interface */
  Interface interface;
  if ((screen_width == 0) || (screen_height == 0)) {
    gfx.get_resolution(&screen_width, &screen_height);
  }
  interface.set_size(screen_width, screen_height);
  interface.set_displayed(true);

  /* Settings of the last run; -f asks for fullscreen in any case. */
  interface.apply_settings();
  if (fullscreen || settings.get("options", "fullscreen", false)) {
    gfx.set_fullscreen(true);
  }

  if (save_file.empty()) {
    interface.open_game_init();
  }

  /* Init game loop */
  EventLoop &event_loop = EventLoop::get_instance();
  event_loop.add_handler(&interface);

  /* Start game loop */
#ifdef __EMSCRIPTEN__
  // WebAssembly: Use browser-friendly main loop
  Log::Info["main"] << "Starting Emscripten main loop...";
  g_event_loop = &event_loop;
  g_interface = &interface;
  g_game_running = true;

  // Set main loop - browser will call main_loop_iteration repeatedly
  // Parameters: function, fps (0 = browser decides), simulate_infinite_loop
  emscripten_set_main_loop(main_loop_iteration, 0, 1);

  // IMPORTANT: Code after emscripten_set_main_loop is never reached!
  // Cleanup happens in main_loop_iteration when cancelled
#else
  // Desktop: Traditional blocking loop
  event_loop.run();

  event_loop.del_handler(&interface);

  /* Options changed by keys (music, sound, fullscreen) too. */
  interface.store_settings();

  Log::Info["main"] << "Cleaning up...";
#endif

  return EXIT_SUCCESS;
}
