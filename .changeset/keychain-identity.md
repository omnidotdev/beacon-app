---
"@omnidotdev/beacon-app": patch
---

The desktop and iOS apps now keep their device identity in the operating system's keychain instead of browser storage, and move an existing identity there on first launch so the device keeps its ID.
