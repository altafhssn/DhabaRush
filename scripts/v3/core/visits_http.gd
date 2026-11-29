extends Node
## Friend visits: the real transport of scripts/v3/core/visits.gd. One
## HTTPRequest node per call (freed when it answers), JSON in and out, a
## short timeout. callback(status, data): status 0 = no answer (offline,
## timeout, refused), data {} unless the body was a JSON object.
## Never awaited: the game loop does not wait for the network.

const TIMEOUT_S := 5.0
const MAX_BODY := 4096
const MAX_LIVE := 4


func request(server: String, method: String, path: String, body: Dictionary, cb: Callable) -> void:
	if server == "" or get_child_count() >= MAX_LIVE:
		cb.call(0, {})
		return
	var h := HTTPRequest.new()
	h.timeout = TIMEOUT_S
	h.body_size_limit = MAX_BODY
	h.max_redirects = 0
	add_child(h)
	h.request_completed.connect(func(result: int, code: int, _headers: PackedStringArray, raw: PackedByteArray) -> void:
		h.queue_free()
		if result != HTTPRequest.RESULT_SUCCESS:
			cb.call(0, {})
			return
		var data: Dictionary = {}
		var parsed: Variant = JSON.parse_string(raw.get_string_from_utf8())
		if parsed is Dictionary:
			data = parsed
		elif code == 200:
			# A 200 that is not JSON (a captive portal's page): no answer.
			cb.call(0, {})
			return
		cb.call(code, data))
	var err: int
	if method == "GET":
		err = h.request(server + path, PackedStringArray(), HTTPClient.METHOD_GET)
	else:
		err = h.request(server + path, PackedStringArray(["Content-Type: application/json"]),
				HTTPClient.METHOD_POST, JSON.stringify(body))
	if err != OK:
		h.queue_free()
		cb.call(0, {})
