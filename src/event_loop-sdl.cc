/*
 * event_loop-sdl.cc - User and system events handling
 *
 * Copyright (C) 2012-2018  Jon Lund Steffensen <jonlst@gmail.com>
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

#include "src/event_loop-sdl.h"

#include <SDL.h>

#include <algorithm>
#include <cmath>
#include <cstring>

#include "src/log.h"
#include "src/gfx.h"
#include "src/freeserf.h"
#include "src/video-sdl.h"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>

#include "src/audio.h"
#include "src/game-manager.h"
#include "src/savegame.h"
#endif

EventLoop &
EventLoop::get_instance() {
  static EventLoopSDL event_loop;
  return event_loop;
}

/* How fast consequtive mouse events need to be generated
 in order to be interpreted as click and double click. */
#define MOUSE_TIME_SENSITIVITY  600
/* How much the mouse can move between events to be still
 considered as a double click. */
#define MOUSE_MOVE_SENSITIVITY  8

EventLoopSDL::EventLoopSDL()
  : zoom_factor(1.f)
  , zoom_level(1.f)
  , drag_button(0)
  , drag_x(0)
  , drag_y(0)
  , last_click_x(0)
  , last_click_y(0)
  , screen(nullptr)
  , next_step(0)
  , running(false) {
  for (unsigned int &click : last_click) click = 0;
  SDL_InitSubSystem(SDL_INIT_EVENTS);
}

void
EventLoopSDL::quit() {
  SDL_Event event;
  std::memset(&event, 0, sizeof(event));
  event.type = SDL_USEREVENT;
  event.user.type = SDL_USEREVENT;
  event.user.code = EventUserTypeQuit;
  event.user.data1 = 0;
  event.user.data2 = 0;
  SDL_PushEvent(&event);
}

void
EventLoopSDL::deferred_call(DeferredCall call, void *data) {
  deferred_calls.push_back(call);

  SDL_Event event;
  std::memset(&event, 0, sizeof(event));
  event.type = SDL_USEREVENT;
  event.user.type = SDL_USEREVENT;
  event.user.code = EventUserTypeCall;
  SDL_PushEvent(&event);
}

// event_loop() has been turned into a SDL based loop.
// The code for one iteration of the original game_loop is in game_loop_iter.
/* Handle one SDL event; false when the loop has to end. */
bool
EventLoopSDL::handle_sdl_event(const SDL_Event &event) {
  Graphics &gfx = Graphics::get_instance();
  unsigned int current_ticks = static_cast<unsigned int>(SDL_GetTicks());
#ifdef __EMSCRIPTEN__
  const bool web_mouse = !SDL_GetHintBoolean(SDL_HINT_TOUCH_MOUSE_EVENTS, SDL_TRUE);
#endif

  switch (event.type) {
    case SDL_MOUSEBUTTONUP: {
      if (drag_button == event.button.button) {
        drag_button = 0;
      }

      if (event.button.button <= 3) {
        // SDL has already converted window coordinates to the logical frame.
        int x = event.button.x;
        int y = event.button.y;
        notify_click(x, y, (Event::Button)event.button.button);

        int bx = static_cast<int>(event.button.x);
        int by = static_cast<int>(event.button.y);
        if (current_ticks - last_click[event.button.button] <
              MOUSE_TIME_SENSITIVITY &&
            bx >= (last_click_x - MOUSE_MOVE_SENSITIVITY) &&
            bx <= (last_click_x + MOUSE_MOVE_SENSITIVITY) &&
            by >= (last_click_y - MOUSE_MOVE_SENSITIVITY) &&
            by <= (last_click_y + MOUSE_MOVE_SENSITIVITY)) {
          notify_dbl_click(x, y, (Event::Button)event.button.button);
        }

        last_click[event.button.button] = current_ticks;
        last_click_x = bx;
        last_click_y = by;
      }
      break;
    }
    case SDL_MOUSEBUTTONDOWN:
      break;
    case SDL_MOUSEMOTION: {
      int mx = static_cast<int>(event.motion.x);
      int my = static_cast<int>(event.motion.y);
      for (int button = 1; button <= 3; button++) {
        if (event.motion.state & SDL_BUTTON(button)) {
          if (drag_button == 0) {
            drag_button = button;
            drag_x = mx;
            drag_y = my;
#ifdef __EMSCRIPTEN__
            mouse_previous_x = mx;
            mouse_previous_y = my;
#endif
            break;
          }

          int dx = mx - drag_x;
          int dy = my - drag_y;
#ifdef __EMSCRIPTEN__
          // Browsers cannot warp the physical pointer. Use successive positions.
          if (web_mouse) {
            dx = mx - mouse_previous_x;
            dy = my - mouse_previous_y;
            mouse_previous_x = mx;
            mouse_previous_y = my;
          }
#endif
          if ((dx == 0) && (dy == 0)) {
              break;
          }

          notify_drag(drag_x, drag_y, dx, dy, (Event::Button)drag_button);

#ifdef __EMSCRIPTEN__
          if (web_mouse) break;
#endif
          Video::get_instance().warp_mouse(drag_x, drag_y);

          break;
        }
      }
      break;
    }
    case SDL_MOUSEWHEEL: {
      SDL_Keymod mod = SDL_GetModState();
      if ((mod & KMOD_CTRL) != 0) {
        int steps = event.wheel.y;
        if (event.wheel.direction == SDL_MOUSEWHEEL_FLIPPED) {
          steps = -steps;
        }
        if (steps != 0) {
          zoom(0.2f * static_cast<float>(steps));
        }
      }
      break;
    }
    case SDL_KEYDOWN: {
      SDL_Keycode sym = event.key.keysym.sym;
      if (sym == SDLK_q &&
          (event.key.keysym.mod & KMOD_CTRL)) {
        quit();
        break;
      }

      unsigned char modifier = 0;
      if (event.key.keysym.mod & KMOD_CTRL) {
        modifier |= 1;
      }
      if (event.key.keysym.mod & KMOD_SHIFT) {
        modifier |= 2;
      }
      if (event.key.keysym.mod & KMOD_ALT) {
        modifier |= 4;
      }

      switch (sym) {
        // Map scroll
        case SDLK_UP: {
          notify_drag(0, 0, 0, -32, Event::ButtonLeft);
          break;
        }
        case SDLK_DOWN: {
          notify_drag(0, 0, 0, 32, Event::ButtonLeft);
          break;
        }
        case SDLK_LEFT: {
          notify_drag(0, 0, -32, 0, Event::ButtonLeft);
          break;
        }
        case SDLK_RIGHT: {
          notify_drag(0, 0, 32, 0, Event::ButtonLeft);
          break;
        }

        case SDLK_PLUS:
        case SDLK_KP_PLUS:
        case SDLK_EQUALS:
          notify_key_pressed('+', 0);
          break;
        case SDLK_MINUS:
        case SDLK_KP_MINUS:
          notify_key_pressed('-', 0);
          break;

        // Video
        case SDLK_f:
          if ((event.key.keysym.mod & KMOD_CTRL) &&
              !(event.key.keysym.mod & KMOD_SHIFT)) {
            gfx.set_fullscreen(!gfx.is_fullscreen());
          } else {
              // if this isn't handled the 'f' key
              // doesn't work for savegame names
              notify_key_pressed(sym, modifier);
          }
          break;
        case SDLK_RIGHTBRACKET:
          zoom(-0.2f);
          break;
        case SDLK_LEFTBRACKET:
          zoom(0.2f);
          break;

        // Misc
        case SDLK_F10:
          notify_key_pressed('n', 1);
          break;

        default:
          notify_key_pressed(sym, modifier);
          break;
      }

      break;
    }
    case SDL_QUIT:
      notify_key_pressed('c', 1);
      break;
    case SDL_WINDOWEVENT:
      if (SDL_WINDOWEVENT_SIZE_CHANGED == event.window.event) {
        apply_zoom();
      }
      break;
    case SDL_RENDER_DEVICE_RESET:
      /* All textures are gone, also the sprites. */
      Image::clear_cache();
      /* fall through */
    case SDL_RENDER_TARGETS_RESET:
      /* The contents of the render targets are gone (Direct3D on window
         resize or device loss): make a new screen and draw everything
         again. */
      apply_zoom();
      notify_invalidate();
      break;
    case SDL_USEREVENT:
      switch (event.user.code) {
        case EventUserTypeQuit:
          return false;
        case EventUserTypeCall: {
          while (!deferred_calls.empty()) {
            deferred_calls.front()(nullptr);
            deferred_calls.pop_front();
          }
          break;
        }
        default:
          break;
      }
      break;
    default:
      break;
  }

  return true;
}

/* The game advances in fixed steps of TICK_LENGTH ms, as the original on
   the vertical blank. The steps follow the clock: when a frame took too
   long, the missed steps are made up before the next drawing, up to
   kMaxCatchUpSteps; beyond that the game slows down instead of freezing
   the screen. Between the steps the loop waits for events. */
void
EventLoopSDL::run() {
  static const int kMaxCatchUpSteps = 5;

  Graphics &gfx = Graphics::get_instance();
  next_step = SDL_GetTicks() + TICK_LENGTH;
  running = true;
  while (running) {
    Uint64 now = SDL_GetTicks();
    Sint32 timeout = (now < next_step) ? static_cast<Sint32>(next_step - now)
                                       : 0;
    SDL_Event event;
    bool have_event = SDL_WaitEventTimeout(&event, timeout);
    while (have_event && running) {
      running = handle_sdl_event(event);
      have_event = SDL_PollEvent(&event);
    }
    if (!running) {
      break;
    }

    now = SDL_GetTicks();
    if (now < next_step) {
      continue;
    }

    int steps = 0;
    while (now >= next_step && steps < kMaxCatchUpSteps) {
      notify_update();
      next_step += TICK_LENGTH;
      steps++;
    }
    if (now >= next_step) {
      next_step = now + TICK_LENGTH;
    }

    if (screen == nullptr) {
      screen = gfx.get_screen_frame();
    }
    notify_draw(screen);
    gfx.swap_buffers();
  }

  if (screen != nullptr) {
    delete screen;
    screen = nullptr;
  }
}

/* One iteration of the event loop for the Emscripten main loop: process
   the pending events and advance the game in fixed steps of TICK_LENGTH
   ms, driven by the browser frame. */
void
EventLoopSDL::run_iteration() {
#ifdef __EMSCRIPTEN__
  if (web_hidden) return;
#endif
  static const int kMaxCatchUpSteps = 5;

  Graphics &gfx = Graphics::get_instance();

  if (next_step == 0) {
    next_step = SDL_GetTicks() + TICK_LENGTH;
    running = true;
  }

  SDL_Event event;
  while (running && SDL_PollEvent(&event)) {
    running = handle_sdl_event(event);
  }
  if (!running) {
    return;
  }

  Uint64 now = SDL_GetTicks();
  if (now < next_step) {
    return;
  }

  int steps = 0;
  while (now >= next_step && steps < kMaxCatchUpSteps) {
    notify_update();
    next_step += TICK_LENGTH;
    steps++;
  }
  if (now >= next_step) {
    next_step = now + TICK_LENGTH;
  }

  if (screen == nullptr) {
    screen = gfx.get_screen_frame();
  }
  notify_draw(screen);
  gfx.swap_buffers();
}

/* Zoom levels are screen pixels per map pixel from 1 (no zoom) down to
   0.2 (5 times), in steps of 0.2. */
void
EventLoopSDL::zoom(float delta) {
#ifdef __EMSCRIPTEN__
  if (!SDL_GetHintBoolean(SDL_HINT_TOUCH_MOUSE_EVENTS, SDL_TRUE)) {
    web_zoom(static_cast<int>(std::lround(-delta / 0.2f)), 0.5, 0.5);
    return;
  }
#endif
  float level = std::round((zoom_level + delta) * 10.f) / 10.f;
  if (level < 0.2f || level > 1.f) {
    return;
  }
  zoom_level = level;
  apply_zoom();
}

/* The panel and the boxes are magnified up to 2 times by zooming the
   whole screen; the map view gets the rest of the zoom on its own, so
   that the panel stays usable. */
void
EventLoopSDL::apply_zoom() {
  Graphics &gfx = Graphics::get_instance();
#ifdef __EMSCRIPTEN__
  if (!SDL_GetHintBoolean(SDL_HINT_TOUCH_MOUSE_EVENTS, SDL_TRUE)) {
    // Only window size and device reset events rebuild the browser backbuffer.
    unsigned int width = 0, height = 0;
    gfx.get_resolution(&width, &height);
    if (width && height) {
      gfx.set_resolution(width, height, gfx.is_fullscreen());
      notify_resize(width, height);
    }
    return;
  }
#endif
  gfx.set_zoom_factor(std::max(zoom_level, 0.5f));
  zoom_factor = gfx.get_zoom_factor();
  gfx.set_map_zoom(zoom_factor / zoom_level);

  unsigned int width = 0;
  unsigned int height = 0;
  gfx.get_resolution(&width, &height);
  notify_resize(
    static_cast<unsigned int>(static_cast<float>(width) * zoom_factor),
    static_cast<unsigned int>(static_cast<float>(height) * zoom_factor));
}

#ifdef __EMSCRIPTEN__
namespace {
enum WebPointerAction {
  WebTap,
  WebSecondaryTap,
  WebDoubleTap,
  WebPanStart,
  WebPan,
};
}  // namespace

void
EventLoopSDL::web_set_hidden(bool hidden) {
  if (web_hidden == hidden) return;
  web_hidden = hidden;
  // Resume on the original cadence without replaying time in the background.
  if (running) next_step = SDL_GetTicks() + TICK_LENGTH;
  SDL_ResetKeyboard();
  SDL_FlushEvents(SDL_KEYDOWN, SDL_MOUSEWHEEL);
  drag_button = 0;
  for (auto &click : last_click) click = 0;
  touch_remainder_x = touch_remainder_y = 0;
}

void
EventLoopSDL::web_pointer(int action, double x, double y,
                          double dx, double dy) {
  if (!running || web_hidden) return;

  unsigned int width = 0, height = 0;
  Graphics::get_instance().get_resolution(&width, &height);
  if (width == 0 || height == 0) return;

  // Browser zoom changes the map view only. Input stays in screen pixels.
  double frame_width = width;
  double frame_height = height;
  int px = static_cast<int>(x * frame_width);
  int py = static_cast<int>(y * frame_height);
  switch (action) {
    case WebTap:
      notify_click(px, py, Event::ButtonLeft);
      break;
    case WebSecondaryTap:
      notify_click(px, py, Event::ButtonRight);
      break;
    case WebDoubleTap:
      notify_dbl_click(px, py, Event::ButtonLeft);
      break;
    case WebPanStart:
      touch_remainder_x = touch_remainder_y = 0;
      break;
    case WebPan: {
      // Move the map with the finger and keep fractions between events.
      touch_remainder_x -= dx * frame_width;
      touch_remainder_y -= dy * frame_height;
      int move_x = static_cast<int>(touch_remainder_x);
      int move_y = static_cast<int>(touch_remainder_y);
      touch_remainder_x -= move_x;
      touch_remainder_y -= move_y;
      if (move_x || move_y) {
        notify_drag(px, py, move_x, move_y, Event::ButtonLeft);
      }
      break;
    }
  }
}

void
EventLoopSDL::web_zoom(int steps, double x, double y) {
  if (!running || web_hidden) return;
  static const float scales[] = {0.8f, 1.f, 1.25f, 1.5f, 2.f, 2.5f, 3.f};
  const int last_level = sizeof(scales) / sizeof(scales[0]) - 1;
  steps = std::max(-last_level, std::min(last_level, steps));
  int next_level = steps == 0 ? 1 :
      std::max(0, std::min(last_level, web_zoom_level + steps));
  if (next_level == web_zoom_level) return;

  Graphics &gfx = Graphics::get_instance();
  unsigned int width = 0, height = 0;
  gfx.get_resolution(&width, &height);
  if (!width || !height) return;

  web_zoom_level = next_level;
  gfx.set_map_zoom(scales[web_zoom_level]);
  notify_map_zoom(static_cast<int>(std::lround(x * width)),
                  static_cast<int>(std::lround(y * height)));
}

void
EventLoopSDL::web_resize(int width, int height) {
  if (!running || width < 400 || height < 300 ||
      width > 1200 || height > 1200) return;
  static_cast<VideoSDL &>(Video::get_instance()).resize_window(width, height);
}

int
EventLoopSDL::web_command(int key, int modifier) {
  if (!running || web_hidden) return -1;
  auto game = GameManager::get_instance().get_current_game();
  if (key == 'z' && modifier == 1) {
    return game && GameStore::get_instance().quick_save("quicksave",
                                                         game.get());
  }
  if (!notify_key_pressed(key, modifier)) return -1;
  if (key == 'p' && game) return game->is_paused();
  if (key == 's') {
    auto sound = Audio::get_instance().get_sound_player();
    return sound ? sound->is_enabled() : -1;
  }
  return 0;
}

extern "C" {
EMSCRIPTEN_KEEPALIVE void
freeserf_web_pointer(int action, double x, double y, double dx, double dy) {
  static_cast<EventLoopSDL &>(EventLoop::get_instance()).web_pointer(
      action, x, y, dx, dy);
}

EMSCRIPTEN_KEEPALIVE void
freeserf_web_zoom(int steps, double x, double y) {
  static_cast<EventLoopSDL &>(EventLoop::get_instance()).web_zoom(steps, x, y);
}

EMSCRIPTEN_KEEPALIVE void
freeserf_web_resize(int width, int height) {
  static_cast<EventLoopSDL &>(EventLoop::get_instance()).web_resize(width, height);
}

EMSCRIPTEN_KEEPALIVE void
freeserf_web_set_hidden(int hidden) {
  static_cast<EventLoopSDL &>(EventLoop::get_instance()).web_set_hidden(hidden != 0);
}

EMSCRIPTEN_KEEPALIVE int
freeserf_web_command(int key, int modifier) {
  return static_cast<EventLoopSDL &>(EventLoop::get_instance()).web_command(
      key, modifier);
}
}
#endif

unsigned int
EventLoopSDL::get_ticks() {
  return static_cast<unsigned int>(SDL_GetTicks());
}

class TimerSDL : public Timer {
 protected:
  SDL_TimerID timer_id;

 public:
  TimerSDL(unsigned int _id, unsigned int _interval, Timer::Handler *_handler)
    : Timer(_id, _interval, _handler), timer_id(0) {}

  virtual ~TimerSDL() {
    stop();
  }

  virtual void run() {
    if (timer_id == 0) {
      timer_id = SDL_AddTimer(interval, TimerSDL::callback, this);
    }
  }

  virtual void stop() {
    if (timer_id != 0) {
      SDL_RemoveTimer(timer_id);
      timer_id = 0;
    }
  }

  static Uint32 callback(Uint32 interval, void *param) {
    TimerSDL *timer = reinterpret_cast<TimerSDL*>(param);
    if (timer->handler != nullptr) {
      timer->handler->on_timer_fired(timer->id);
    }
    return interval;
  }
};

Timer *
Timer::create(unsigned int _id, unsigned int _interval,
              Timer::Handler *_handler) {
  return new TimerSDL(_id, _interval, _handler);
}
