# make        build the game
# make test   build it, then play it automatically in an emulator
# make play   build it and serve the browser player
# make cart   build it and put it on the cartridge in your Chromatic
GBDK ?= .tools/gbdk
PORT ?= 8123
# https://github.com/adraffy/cartboy, installed or in the folder next to this one
CART ?= $(or $(wildcard ../cartboy/cli.js),cartboy)

ROM := build/boombox.gbc
SRC := $(sort $(wildcard src/*.c src/*.s))

all: $(ROM)

build/art.c: convert.mjs model.mjs
	node convert.mjs build

# -yC: Game Boy Color only.  -yt0x19: MBC5 cartridge.  -yoA: as big as it needs to be.
# Most of the pictures go in after compiling. See convert.mjs.
$(ROM): $(SRC) $(wildcard src/*.h) build/art.c addbanks.mjs Makefile
	$(GBDK)/bin/lcc -Isrc -Ibuild -Wl-j -Wm-yC -Wm-yt0x19 -Wm-yoA -Wm-yn"BOOMBOX" -o $@ $(SRC) build/art.c
	node addbanks.mjs $(ROM) build/banks.bin

test: $(ROM)
	node playtest.mjs

play: $(ROM)
	@echo "Open http://localhost:$(PORT)/tools/player/"
	python3 -m http.server $(PORT) --bind 127.0.0.1

cart: $(ROM)
	@$(CART) $(ROM)

clean:
	rm -rf build

.PHONY: all test play cart clean
