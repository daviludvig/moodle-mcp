---
name: Feature request
about: A new tool or capability
labels: enhancement
---

## Description

What tool/capability should be added?

## Motivation

What could a student ask Claude that this would enable?

## Suggested tools

- `moodle_do_the_thing` — what it takes as input, what it returns

## Web Services

Which Moodle web service function(s) this would call (e.g.
`mod_forum_get_forums_by_courses`). If you're not sure whether it's enabled
on your Moodle instance, check the `functions` array returned by
`core_webservice_get_site_info` (via the `moodle_whoami` tool) before filing —
see [CONTRIBUTING.md](../../CONTRIBUTING.md#adding-a-new-moodle-tool).
