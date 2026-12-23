---
'@primer/behaviors': patch
---

Fix `iterateFocusableElements` throwing a `NotSupportedError` in Firefox by not passing a callback filter to `TreeWalker`
