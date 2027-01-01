# make        build the game
# make test   build it, then play it automatically in an emulator
# make check  check the types in scripts/
# make play   build it and serve the browser player
# make cart   build it and put it on the cartridge in your Chromatic
GBDK ?= .tools/gbdk
BUN ?= bun
PORT ?= 8123
# https://github.com/adraffy/cartboy, installed or in the folder next to this one
CART ?= $(or $(wildcard ../cartboy/cli.js),cartboy)

# What the title says: the last tag, with a + if anything changed since
VERSION ?= $(or $(shell git describe --tags --match 'v*' --dirty=+ 2>/dev/null | sed -E 's/-[0-9]+-g[0-9a-f]+\+?$$/+/'),dev)

ROM := build/boombox.gbc
SRC := $(sort $(wildcard src/*.c src/*.s))

all: $(ROM)

# Only written when it is another one, so that nothing is built again without a reason.
build/version.txt: FORCE
	@mkdir -p build
	@echo '$(VERSION)' | cmp -s - $@ || echo '$(VERSION)' > $@

build/art.c: build/version.txt $(addprefix scripts/,convert.ts model.ts cheer.ts map.ts page.ts music.ts title.ts titledata.ts)
	$(BUN) scripts/convert.ts build

# -yC: Game Boy Color only.  -yt0x19: MBC5 cartridge.  -yoA: as big as it needs to be.
# Most of the pictures go in after compiling. See scripts/convert.ts.
$(ROM): $(SRC) $(wildcard src/*.h) build/art.c scripts/addbanks.ts Makefile
	$(GBDK)/bin/lcc -Isrc -Ibuild -Wl-j -Wm-yC -Wm-yt0x19 -Wm-yoA -Wm-yn"BOOMBOX" -o $@ $(SRC) build/art.c build/art1.c
	$(BUN) scripts/addbanks.ts $(ROM) build/banks.bin

test: $(ROM)
	$(BUN) scripts/playtest.ts

check:
	$(BUN) install --frozen-lockfile
	$(BUN) run check

play: $(ROM)
	@echo "Open http://localhost:$(PORT)/tools/player/"
	python3 -m http.server $(PORT) --bind 127.0.0.1

cart: $(ROM)
	@$(CART) $(ROM)

clean:
	rm -rf build

.PHONY: all test check play cart clean FORCE
