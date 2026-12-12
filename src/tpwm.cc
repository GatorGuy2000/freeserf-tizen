/*
 * tpwm.cc - Uncomprassing TPWM'ed content
 *
 * Copyright (C) 2015-2017  Wicked_Digger  <wicked_digger@mail.ru>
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

#include "src/tpwm.h"

#include <string>
#include <memory>

#include "src/freeserf_endian.h"
#include "src/debug.h"

UnpackerTPWM::UnpackerTPWM(PBuffer _buffer) : Convertor(_buffer) {
  if (buffer->get_size() < 8) {
    throw ExceptionFreeserf("Data is not TPWM archive");
  }

  PBuffer id = buffer->pop(4);
  if ((std::string)*id.get() != "TPWM") {
    throw ExceptionFreeserf("Data is not TPWM archive");
  }
}

PBuffer
UnpackerTPWM::convert() {
  size_t res_size = buffer->pop<uint16_t>();
  PMutableBuffer result = std::make_shared<MutableBuffer>(res_size, Buffer::EndianessBig);

  size_t remaining = buffer->get_size() - 6;
  auto next_byte = [&]() {
    if (remaining == 0) {
      throw ExceptionFreeserf("TPWM source data corrupted");
    }
    --remaining;
    return buffer->pop<uint8_t>();
  };

  while (remaining != 0) {
    uint8_t flags = next_byte();
    for (int bit = 0x80; bit != 0; bit >>= 1) {
      const size_t written = result->get_size();
      if (flags & bit) {
        const size_t code = next_byte();
        const size_t length = (code & 0x0F) + 3;
        const size_t distance = ((code << 4) & 0x0F00) | next_byte();
        if (distance == 0 || distance > written || length > res_size - written) {
          throw ExceptionFreeserf("TPWM source data corrupted");
        }
        const auto *output = static_cast<const uint8_t*>(result->get_data());
        for (size_t i = 0; i < length; ++i) {
          result->push<uint8_t>(output[written - distance + i]);
        }
      } else {
        if (written == res_size) {
          throw ExceptionFreeserf("TPWM source data corrupted");
        }
        result->push<uint8_t>(next_byte());
      }
    }
  }

  if (result->get_size() != res_size) {
    throw ExceptionFreeserf("TPWM source data corrupted");
  }

  return result;
}
