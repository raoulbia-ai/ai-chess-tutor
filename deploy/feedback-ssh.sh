#!/bin/bash
# Adds a login that can do one thing: print the feedback inbox, for `npm run feedback -- --from <ssh host>`.
# Run once as root on the serving host. Running it again replaces the key.
#   sudo bash feedback-ssh.sh "<public key>" <tailnet address allowed to connect> [inbox file]
# It is a second SSH service on port 2222 of the tailnet address, with its own settings: only the user "feedback",
# only this key, only from that one address, and every session runs the same command, with no shell, terminal,
# file transfer or forwarding. The host's normal SSH and the tailnet's SSH rules are left as they are.
# To remove it:
#   systemctl disable --now feedback-ssh; userdel feedback
#   rm /etc/systemd/system/feedback-ssh.service /etc/ssh/feedback_sshd_config /etc/ssh/feedback_key /etc/sudoers.d/feedback-inbox
set -euo pipefail
key=${1:?public key missing} from=${2:?allowed address missing}
inbox=${3:-/home/chess/apps/chess-tutor-live/feedback/inbox.jsonl} owner=chess port=2222
[[ $key =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ [A-Za-z0-9@._-]+)?$ ]] || { echo 'Expected one ssh-ed25519 public key.' >&2; exit 1; }
[[ $from =~ ^100(\.[0-9]{1,3}){3}$ ]] || { echo 'Expected a tailnet IPv4 address (100.x.y.z).' >&2; exit 1; }
[[ $inbox =~ ^/[A-Za-z0-9/._-]+$ ]] || { echo 'Unexpected inbox path.' >&2; exit 1; }
address=$(tailscale ip -4)
print="/usr/bin/cat $inbox"

id feedback &>/dev/null || useradd --system --home-dir /nonexistent --no-create-home --shell /bin/sh feedback

# The inbox belongs to the app's user: allow this one exact command as that user, and nothing else.
rule=$(mktemp)
echo "feedback ALL=($owner) NOPASSWD: $print" > "$rule"
visudo -cf "$rule"
install -m 440 -o root -g root "$rule" /etc/sudoers.d/feedback-inbox
rm "$rule"

echo "restrict,from=\"$from\" $key" > /etc/ssh/feedback_key
chmod 644 /etc/ssh/feedback_key
cat > /etc/ssh/feedback_sshd_config <<CONFIG
ListenAddress $address:$port
HostKey /etc/ssh/ssh_host_ed25519_key
PidFile none
AllowUsers feedback
AuthorizedKeysFile /etc/ssh/feedback_key
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
UsePAM yes
ForceCommand /usr/bin/sudo -n -u $owner $print
DisableForwarding yes
PermitTTY no
PermitUserRC no
PermitUserEnvironment no
MaxSessions 1
PrintMotd no
CONFIG

cat > /etc/systemd/system/feedback-ssh.service <<'UNIT'
[Unit]
Description=Read-only SSH login for the chess tutor feedback inbox
After=network-online.target tailscaled.service
Wants=network-online.target

[Service]
RuntimeDirectory=sshd
RuntimeDirectoryPreserve=yes
ExecStartPre=/usr/sbin/sshd -t -f /etc/ssh/feedback_sshd_config
ExecStart=/usr/sbin/sshd -D -e -f /etc/ssh/feedback_sshd_config
# The tailnet address can appear a little after boot.
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
UNIT
mkdir -p /run/sshd
/usr/sbin/sshd -t -f /etc/ssh/feedback_sshd_config
systemctl daemon-reload
systemctl enable feedback-ssh
systemctl restart feedback-ssh
echo "Ready: feedback@$address port $port"
