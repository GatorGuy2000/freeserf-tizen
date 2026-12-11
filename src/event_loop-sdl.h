/*
 * event_loop-sdl.h - User and system events handling
 *
 * Copyright (C) 2012-2017  Jon Lund Steffensen <jonlst@gmail.com>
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

#ifndef SRC_EVENT_LOOP_SDL_H_
#define SRC_EVENT_LOOP_SDL_H_

#include <SDL.h>

#include <list>

#include "src/event_loop.h"

class EventLoopSDL : public EventLoop {
 public:
  typedef enum EventUserType {
    EventUserTypeQuit,
    EventUserTypeCall,
  } EventUserType;

 protected:
  std::list<DeferredCall> deferred_calls;
  float zoom_factor;   // Zoom of the whole screen (panel and boxes)
  float zoom_level;    // Zoom of the map view, 1 = none

  /* Mouse state between events. */
  int drag_button;
  int drag_x;
  int drag_y;
  unsigned int last_click[6];
  int last_click_x;
  int last_click_y;

  Frame *screen;

  /* Emscripten main loop state. */
  Uint64 next_step;
  bool running;

#ifdef __EMSCRIPTEN__
  bool web_hidden = false;
  int web_zoom_level = 1;
  int mouse_previous_x = 0;
  int mouse_previous_y = 0;
  double touch_remainder_x = 0;
  double touch_remainder_y = 0;
#endif

 public:
  EventLoopSDL();

  virtual void quit();
  virtual void run();
  virtual void run_iteration();  // For the Emscripten main loop
  virtual void deferred_call(DeferredCall call, void *data);
  virtual unsigned int get_ticks();

#ifdef __EMSCRIPTEN__
  void web_pointer(int action, double x, double y, double dx, double dy);
  int web_command(int key, int modifier);
  void web_zoom(int steps, double x, double y);
  void web_resize(int width, int height);
  void web_set_hidden(bool hidden);
#endif

 protected:
  void zoom(float delta);
  void apply_zoom();
  bool handle_sdl_event(const SDL_Event &event);
};

#endif  // SRC_EVENT_LOOP_SDL_H_
