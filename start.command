#!/bin/zsh
# Double-click to turn Zordon on and open its Command Center in the browser. This window can then be closed.
cd "$(dirname "$0")"
exec node plugin/method/turn-on.mjs --open
