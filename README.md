# setup-oc-cloud

A GitHub Action that puts [`oc-cloud`](https://www.npmjs.com/package/@open-conduit/oc-cloud), the command line for Open Conduit Cloud, on `PATH`.

```yaml
- uses: open-conduit/setup-oc-cloud@v0.1.0
- run: oc-cloud work run --scope ci --kind ci.task --binding agent --title "Fix the flaky test"
  env:
    OC_API_TOKEN: ${{ secrets.OC_RUN_TOKEN }}
    OC_WORKSPACE: acme
```

The action's tag is `oc-cloud`'s version. The command is in this repository, so nothing is downloaded when the action runs, and pinning the action to a commit pins the command too. It needs no `setup-node`.

It has one output, `version`. The commands and their exit codes are in [`package/README.md`](package/README.md).

On your own machine, install it from npm instead: `npm install --global @open-conduit/oc-cloud`.

This repository is written by Open Conduit's release workflow, one commit for each version. Changes made here are overwritten by the next one.
