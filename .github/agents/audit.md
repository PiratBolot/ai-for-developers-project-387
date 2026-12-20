---
mode: primary
description: Analyzes saved Lighthouse evidence for scheduled issue publication.
permissions:
  - action: '*'
    resource: '*'
    effect: deny
  - action: read
    resource: .audit-results/*
    effect: allow
  - action: glob
    resource: '*'
    effect: allow
  - action: grep
    resource: '*'
    effect: allow
  - action: edit
    resource: .audit-results/analysis.json
    effect: allow
  - action: question
    resource: '*'
    effect: deny
---
