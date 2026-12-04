#!/bin/sh
# Install the arcade server as a systemd user service that starts at boot (no sudo needed, usually).
set -e
here=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p ~/.config/systemd/user
sed "s#%h/Desktop/yeet-spider-arcade#$here#" "$here/deploy/yeet-spider-arcade.service" > ~/.config/systemd/user/yeet-spider-arcade.service
systemctl --user daemon-reload
systemctl --user enable --now yeet-spider-arcade.service
# keep user services running when nobody is logged in, so it's up right after a reboot
loginctl enable-linger "$USER" || echo "Couldn't turn on lingering: run  sudo loginctl enable-linger $USER  so it starts before you log in."
systemctl --user --no-pager status yeet-spider-arcade.service | head -5
