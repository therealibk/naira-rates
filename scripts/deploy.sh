#!/bin/sh
# Uploads the static build (out/) and the PHP rates endpoint to a Hostinger domain.
#
#   npm run deploy -- yourdomain.com
#
# The domain must already be added in hPanel (it gets a domains/<domain>/public_html folder).
# Files already on the server are never deleted, and the script stops if the folder
# looks like another site (WordPress or an unknown index.php), so it can't overwrite one.
set -e

DOMAIN="$1"
[ -n "$DOMAIN" ] || { echo "Usage: npm run deploy -- yourdomain.com"; exit 1; }

# Server details live in .deploy.env (gitignored), e.g.
#   HOST=user@server-ip
#   PORT=65002
#   KEY="$HOME/.ssh/your_hostinger_key"
[ -f .deploy.env ] || { echo "Create .deploy.env with HOST, PORT and KEY (see scripts/deploy.sh)."; exit 1; }
. ./.deploy.env
[ -n "$HOST" ] && [ -n "$PORT" ] && [ -n "$KEY" ] || { echo ".deploy.env needs HOST, PORT and KEY."; exit 1; }
REMOTE="domains/$DOMAIN/public_html"
SSH="ssh -i $KEY -p $PORT -o BatchMode=yes"

[ -f out/index.html ] || { echo "Run npm run build first"; exit 1; }

# Safety checks on the target folder.
$SSH $HOST "test -d $REMOTE" || { echo "No $REMOTE on the server. Add $DOMAIN in hPanel first."; exit 1; }
if $SSH $HOST "test -e $REMOTE/wp-config.php"; then
  echo "$REMOTE has a WordPress site in it. Not deploying."; exit 1
fi
if $SSH $HOST "test -e $REMOTE/index.php && ! grep -qi hostinger $REMOTE/index.php"; then
  echo "$REMOTE/index.php belongs to another site. Not deploying."; exit 1
fi
if $SSH $HOST "test -e $REMOTE/index.html && ! grep -q 'Naira Rates' $REMOTE/index.html"; then
  echo "$REMOTE/index.html belongs to another site. Not deploying."; exit 1
fi

STAMP=$(date +%Y-%m-%d-%H%M%S)
$SSH $HOST "mkdir -p ~/backups/naira-rates-$STAMP && cp -rp $REMOTE/. ~/backups/naira-rates-$STAMP/ 2>/dev/null || true"

# Hostinger's placeholder index.php would win over index.html; move it aside.
$SSH $HOST "if [ -e $REMOTE/index.php ] && grep -qi hostinger $REMOTE/index.php; then mv $REMOTE/index.php ~/backups/naira-rates-$STAMP/hostinger-placeholder-index.php; fi"

# Assets, API and inner pages first, the homepage last, so visitors never load a page whose files
# are missing. The leading slash keeps the exclude to the top index.html only.
rsync -az --exclude '/index.html' --exclude 'api/cache/*.json' --exclude 'api/data/*.sqlite*' --exclude 'api/data/mail.ini' --exclude 'api/data/outbox' -e "$SSH" out/ "$HOST:$REMOTE/"
rsync -az -e "$SSH" out/index.html "$HOST:$REMOTE/index.html.new"
$SSH $HOST "chmod 644 $REMOTE/index.html.new && mv $REMOTE/index.html.new $REMOTE/index.html && mkdir -p $REMOTE/api/cache $REMOTE/api/data && chmod 755 $REMOTE/api/cache $REMOTE/api/data && rm -f $REMOTE/api/manual-rates.json"

# A fresh upload replaces the homepage and route pages with their placeholder rate tables.
# Run the scheduled job once now so they are filled straight away, not up to 15 minutes later.
$SSH $HOST "cd $REMOTE/api && php cron.php" | grep -i snapshot || echo "Note: the rates job did not report a snapshot; it will fill at the next scheduled run."

echo "Deployed to https://$DOMAIN"
echo "Previous contents saved in ~/backups/naira-rates-$STAMP on the server."
curl -s -m 30 "https://$DOMAIN/api/rates.php?from=GBP&mode=send&amount=500" | head -c 200; echo
