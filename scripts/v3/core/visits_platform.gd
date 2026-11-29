extends RefCounted
## Friend visits: what differs per platform (docs/visits/build-plan-step1.md,
## part F). Step 1 so far: share() copies the invitation to the clipboard on
## every platform. The Android share sheet and reading the link that opened
## the game are part F and wait for test builds on a phone.

const MESSAGE := "Come and see my dhaba in Dhaba Rush! %s"

## Hands the invitation to the player. Returns how: "copied" (clipboard) or
## "" when there is no link.
static func share(link: String) -> String:
	if link == "":
		return ""
	DisplayServer.clipboard_set(MESSAGE % link)
	return "copied"
