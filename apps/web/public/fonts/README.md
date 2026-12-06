# Fonts

Self-hosted so a build never depends on a third-party server and a bidder on 4G
never waits on one. Two subsets each: `latin` for ordinary text and `latin-ext`
for the naira sign (U+20A6) and the grave accent in "Ojà". The `unicode-range`
in `globals.css` means a phone downloads only the subset it needs.

| File               | Family   | Licence                                                               |
| ------------------ | -------- | --------------------------------------------------------------------- |
| `fraunces-*.woff2` | Fraunces | SIL Open Font License 1.1 — https://github.com/undercasetype/Fraunces |
| `inter-*.woff2`    | Inter    | SIL Open Font License 1.1 — https://github.com/rsms/inter             |

Both are variable fonts, so one file covers every weight we use.
