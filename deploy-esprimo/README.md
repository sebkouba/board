# Our fork of vercel/board

- `main` is a copy of upstream. Never commit to it.
- `ours` is an upstream release plus our commits: this folder and the Kanban page
  (`packages/board/inspector/kanban.tsx`, listed in `PAGES` in `App.tsx`). The server runs it.

The repo is public: no hostnames, tokens or board data in it.

## Deploy

```bash
git push origin ours
ssh esprimo '~/board/src/deploy-esprimo/deploy.sh'
```

It builds, backs up `data` and `config` to `~/board/backups`, restarts, and puts the old image and
the backup back if the new one isn't healthy. To undo a later one, deploy an older branch or commit;
restore a backup by hand only if its data is wanted too.

## Take an upstream release

```bash
git fetch upstream --tags
git push origin upstream/main:main
git switch ours && git merge '@vercel/board@X.Y.Z'
npx -y pnpm@11 install && npx -y pnpm@11 --filter @vercel/board typecheck && npx -y pnpm@11 --filter @vercel/board test
git push origin ours                              # then deploy, as above
npm i -g @vercel/board@X.Y.Z                      # the CLI on this machine
```

Test on Node 26: Node 24.13 prints an SQLite warning that fails one test in `cli-embedded.test.ts`.
Read `packages/board/CHANGELOG.md` for breaking changes first.

## First time on a server

```bash
mkdir -p ~/board && cd ~/board
git clone --branch ours https://github.com/sebkouba/board.git src
echo 'BOARD_TAILSCALE=<machine>.<tailnet>.ts.net:8443' > .env
sudo tailscale serve --bg --https=8443 http://127.0.0.1:4100
```

`deploy.sh` replaces a board that's running, so start the first one with `compose.yaml` and a
built `BOARD_IMAGE` by hand.
