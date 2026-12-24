---
"@omnidotdev/beacon-app": patch
---

The app can now connect to a self-hosted gateway that has an API key: enter the key with the gateway's address in setup, and the app keeps it in the device's keychain, or for the browser session on the web. If the gateway later refuses the key, the app forgets it and asks for it again in setup.
