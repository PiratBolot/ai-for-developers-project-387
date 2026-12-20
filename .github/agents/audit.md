---
mode: primary
description: Analyzes saved Lighthouse evidence and publishes the audit through scoped GitHub tools.
permissions:
  - action: '*'
    resource: '*'
    effect: deny
  - action: read
    resource: .audit-results/*
    effect: allow
  - action: audit_gh_search
    resource: '*'
    effect: allow
  - action: audit_gh_publish
    resource: '*'
    effect: allow
  - action: question
    resource: '*'
    effect: deny
---
