# oc-cloud

Open Conduit Cloud from the command line: submit Work to a hosted workspace, wait for it, and take its result, from CI or your own machine.

## Install

On your own machine, with Node 24 or later:

```sh
npm install --global @open-conduit/oc-cloud
oc-cloud --version
```

In GitHub Actions:

```yaml
- uses: open-conduit/setup-oc-cloud@v0.4.0
```

In another CI, install a pinned version: `npm install --global @open-conduit/oc-cloud@0.4.0`. It is one file with no dependencies.

## Sign in

On your own machine:

```sh
oc-cloud login            # opens your browser; choose what it may do, and approve
export OC_WORKSPACE=acme  # the workspace's id, slug or exact name
oc-cloud workspace get
```

Approving needs an owner or admin of your org. Over SSH, use `oc-cloud login --no-browser`. `oc-cloud logout` revokes the credential and removes it.

In GitHub Actions, an owner or admin makes a CI trust on the dashboard's API credentials page, saying which repository and branch or environment may get in. Give the job `permissions: id-token: write` and set `OC_OIDC_TRUST` to the trust's id: there is no secret to keep.

In another CI, an owner or admin issues a credential (`occ_…`) on the dashboard's API credentials page. Keep it in the CI's secrets and pass it to the step as `OC_API_TOKEN`, which wins over a login. There is no `--token` flag, because a flag shows in logs and the process list.

Reading Work and checking a whole config (`config validate --file`) need the `view` role, submitting and cancelling Work `operate`, and reading or changing config `admin`.

## Look into Work

```sh
oc-cloud work list --state failed
oc-cloud work log "$WORK_ID"
oc-cloud work result "$WORK_ID" --artifacts-dir artifacts/
```

`work log` prints what the agent did in the latest run: its messages, tool calls and errors. `work runs` lists every run, and `work log --run N` reads an earlier one. `work result` prints the outcome and saves the files the run kept, and `work wait` follows Work that is still going.

The ID can also be the Work's URL in the dashboard, which names the workspace too.

## Run Work

```sh
oc-cloud work run --scope ci --kind ci.task --binding agent \
  --title "Fix the flaky test" --body-file task.md \
  --timeout 30m --cancel-on-timeout
```

In GitHub Actions, that's all. Anywhere else, add `--idempotency-key` with something new for each piece of work, such as your pipeline's name and build number: running the command again with the same key within 30 days doesn't submit it twice.

`oc-cloud --help` lists every command.

## Exit codes

| Code | Means |
| --- | --- |
| 0 | Done |
| 1 | The Work failed |
| 2 | The Work was cancelled |
| 3 | Still going when `--timeout` ran out |
| 4 | The agent handed the Work back to a person |
| 5 | The config isn't valid; nothing was applied |
| 6 | Conflict: the config changed meanwhile, or an idempotency key was reused for a different request |
| 7 | The workspace failed, or wasn't ready in time |
| 8 | The credential was refused |
| 9 | No such workspace, Work or artifact for this credential |
| 10 | Any other refusal, or the API couldn't be reached |
| 64 | The command line was wrong |

They are never renumbered. JSON goes to stdout and progress to stderr.
