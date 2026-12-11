# Operations

## Environments

<Name, purpose, URL, how it differs from production.>

## Deploy and release

<Trigger, branch or tag that deploys, prechecks, smoke tests, who approves.>

## Migrations

<How they run, backward-compatibility window, destructive cleanup as a separate step.>

## Rollback and fix-forward

<Per component: how to revert, how long it takes, what cannot be reverted.>

## Backup and restore

- What is backed up, where, retention:
- Last restore test: <YYYY-MM-DD, result>

## Health checks and dashboards

<Endpoints, dashboards showing user-visible behaviour.>

## Alert playbooks

<!-- One page per alert, linked to a saved query. -->

| Alert | Meaning | First checks | Fix / escalate |
|---|---|---|---|

## Secrets rotation

<Which secrets, where stored, rotation steps and cadence.>

## Decommission checklist

<What to shut off and delete when this system is retired.>
