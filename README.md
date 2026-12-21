# Windows browser integration check

Runs on manual dispatch only, using a standard Windows runner. The test checks a single synthetic four-band image over an authenticated WebRTC data channel. The isolated fixture runs on a separate computer. Test credentials are short-lived in practice because the fixture is removed after the test. No production files, website sources or account credentials are stored in the repository.

The workflow prints only stage names and non-identifying connectivity statistics. It does not record IPs, logs of network requests, screenshots or browser state.
