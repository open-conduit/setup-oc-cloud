# setup-oc-cloud

A GitHub Action that puts [`oc-cloud`](https://www.npmjs.com/package/@open-conduit/oc-cloud), the command line for Open Conduit Cloud, on `PATH`.

```yaml
permissions:
  contents: read
  id-token: write
steps:
  - uses: open-conduit/setup-oc-cloud@v0.2.0
  - run: oc-cloud work run --scope ci --kind ci.task --binding agent --title "Fix the flaky test"
    env:
      OC_OIDC_TRUST: ${{ vars.OC_RUN_TRUST }}
      OC_WORKSPACE: acme
```

`OC_OIDC_TRUST` is the id of a CI trust, made on the dashboard's API credentials page: the job gets in by who it is, with no secret. To use a credential from your secrets instead, set `OC_API_TOKEN`.

The action's tag is `oc-cloud`'s version. The command is in this repository, so nothing is downloaded when the action runs, and pinning the action to a commit pins the command too. It needs no `setup-node`.

It has one output, `version`. The commands and their exit codes are in [`package/README.md`](package/README.md).

On your own machine, install it from npm instead: `npm install --global @open-conduit/oc-cloud`.

This repository is written by Open Conduit's release workflow, one commit for each version. Changes made here are overwritten by the next one.
