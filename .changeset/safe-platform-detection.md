---
'@primer/behaviors': patch
---

Make `isMacOS` safe when reading `navigator.platform` throws or returns a non-string value (e.g. proxied or restricted navigators)
