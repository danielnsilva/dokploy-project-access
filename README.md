# dokploy-project-access

> Community project, not affiliated with or endorsed by Dokploy.

In Dokploy, giving a member access to a project only makes the project visible.
Each service inside it has to be ticked by hand, and every service created later
needs another visit to **Settings → Users → Add Permissions**.

This tool closes that gap from the outside. It runs next to Dokploy and, every
few minutes, applies one rule:

**A member with access to a project gets access to every environment and every
service inside it, including the ones created later.**

A typical use is to give each team its project once. Whatever any member
creates inside it then becomes visible to the whole team within minutes.

## How it behaves

- **It only adds access, never removes it.** To take access away, untick the
  project in Dokploy. The dialog already removes the project's environments and
  services with it.
- **Owners and admins are ignored**, since they already see everything.
- **Nothing else is touched.** The `can*` permissions, git providers and servers
  are sent back exactly as read. If any of them cannot be read, that member is
  skipped and the problem is logged. Nothing is guessed.
- **Every write is checked** by reading the member again.
- **One failure does not stop the rest.** An organization or member that fails
  is logged and the others go on.

## Access is shared per project

When you tick a single service in Dokploy, the dialog also ticks its project.
From the outside, that looks exactly like a project grant, so **on the next pass
the member gets the whole project**. Access to one service without the rest of
its project is not possible while this tool runs.

## Requirements

- Dokploy v0.29.0 or later.
- One API key per organization (a key is bound to the organization chosen when
  it was created). Generate it in your Dokploy profile settings, choosing the
  organization, as its owner or an admin. Leave rate limiting off when creating
  the key, since the sync makes a few requests every cycle.

## Install in Dokploy

1. Create a **Compose** service and paste [docker-compose.yml](docker-compose.yml) as
   its raw source, or point it at this repository.
2. In **Environment**, set:

   | Variable | Default | |
   | --- | --- | --- |
   | `DOKPLOY_API_KEYS` | required | One key per organization, separated by commas or newlines. |
   | `DOKPLOY_URL` | `http://dokploy:3000` | Dokploy's address. The default reaches it over `dokploy-network`, and a public `https://` URL also works. |
   | `DRY_RUN` | `true` in the compose file | Only log what would change. |
   | `SYNC_INTERVAL_SECONDS` | `300` | Time between passes (minimum 30). |

   Several organizations, one key each, in any order:

   ```env
   DOKPLOY_API_KEYS=<key of organization 1>,<key of organization 2>,<key of organization 3>
   ```

3. Deploy and read the logs. Every pass either says each organization is up to
   date or lists what it would add.
4. When the dry run looks right, set `DRY_RUN=false` and redeploy.

To add an organization later, generate its key, add it to `DOKPLOY_API_KEYS` and redeploy.
To update, change the image tag in the compose file and redeploy.

## Logs

One line per change, for example:

```text
INFO  [<organization name>] added to ana@example.com 1 service(s): Shop/production/cache
```

Logs contain member emails. The compose file keeps at most 30 MB (3 × 10 MB).
API keys are never printed, and a key that fails is referred to by its position.

## Run outside Dokploy

Copy `.env.example` to `.env` and fill it in. On the Dokploy server,
`docker compose up -d` runs the sync the same way Dokploy would. Anywhere else,
Node 22.18 or later runs the TypeScript sources directly, with no runtime
dependencies to install:

```sh
node --env-file=.env src/main.ts --once
```

For development, `npm ci` installs the tools, `npm test` runs the tests against
an in-memory fake of the Dokploy API, and `npm run typecheck` checks the types.
The tests in `test/integration` install a real Dokploy and run the sync against
it. GitHub Actions runs them before every release, against v0.29.0 and the
latest Dokploy, and every week against the latest Dokploy.

## When Dokploy ships project-level access

If Dokploy starts granting a project's services along with the project, stop
this service. Members it updated hold the project and all of its services,
which is what a project-level grant means.

## License

[MIT](LICENSE)
