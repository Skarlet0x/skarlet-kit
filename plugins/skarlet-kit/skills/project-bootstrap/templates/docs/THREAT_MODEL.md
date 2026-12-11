# Threat model

## Scope and assets

<What is modelled; what an attacker would want.>

## System model

```mermaid
flowchart LR
  u([User]) -->|request| p[Process] --> s[(Store)]
```

## Trust boundaries

<Where data crosses privilege or ownership; the reason for each.>

## Threats (STRIDE, per element)

| Element | Spoofing | Tampering | Repudiation | Info disclosure | Denial of service | Elevation |
|---|---|---|---|---|---|---|

## Responses

<Per threat: mitigate, eliminate, transfer or accept, and the control or test.>

## Accepted risks

<Risk, owner, reason, review date.>

## Review log

| Date | Trigger | Changes |
|---|---|---|
