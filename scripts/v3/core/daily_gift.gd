extends RefCounted
## Module "gift" (8 Dec 2026, owner): the daily gift; since Stage 2 (17 Dec)
## shown as Rani's MORNING SALAAM, and its last day adds a staff gift. One gift per local
## calendar day once the tutorial is done, on a 7-day card that loops
## (economy "daily_gift": day k pays minutes[k] minutes of
## Game.reward_rate_per_min(), at least rate_floor a minute, rounded to 2
## figures). A missed day loses nothing: the card waits at the same day.
## The clock (content plan X9.3): the day of the last claim is saved as a
## day number; a gift is ready only on a LATER day. Moving the clock ahead
## takes days early but never twice, and after moving it back nothing pays
## until the real date passes the last claimed one.
## The HUD's GIFT button shows while ready() (free play has run
## after_free_play_s, so it never lands on the tutorial's end).
## Off in debug runs with user args unless they hold --gift or --date (the
## QA baselines stay as they were); --gift=none switches it off.
## Game delegates gift_ready / gift_state / claim_gift here and emits
## gift_changed().
## No class_name: Game loads this by path. Saved under save["sys"]["gift"]:
## {n, day}.
## Stage 3 (17 Dec 2026): while recipe stars run, the card's star_day() also
## gives a recipe star (Game.stars_gift(); last_star names its dish).

const DEF := {"rate_floor": 30.0, "after_free_play_s": 180.0}
const CHECK_S := 1.0
## Stage 2: loyalty everyone gets on the card's last day (careers only).
const STAFF_GIFT := 10

var game: Node
var claimed: int = 0            # gifts claimed so far (the card's day = claimed % days)
var last_day: int = -1          # local day number of the last claim (-1 = never)
var _pin: int = -1              # debug_now(): pinned unix time (-1 = the clock)
var _args_allow: bool = true
var _args_none: bool = false
var _debug_allow: bool = false
var _was_ready: bool = false
var _check_t: float = 0.0
var _quote: float = -1.0        # today's amount as last shown (paid as shown)
var _quote_n: int = -1
## Stage 3: the dish the last claim gave a recipe star to ("" = none; session only).
var last_star: String = ""


# ================================================================ module interface
func setup(g: Node) -> void:
	game = g
	var args: PackedStringArray = OS.get_cmdline_user_args()
	_args_allow = args.is_empty()
	for a: String in args:
		if a.begins_with("--gift") or a.begins_with("--date"):
			_args_allow = true
		if a == "--gift=none":
			_args_none = true


func save_dict() -> Dictionary:
	if claimed <= 0 and last_day < 0:
		return {}
	return {"n": claimed, "day": last_day}


func load_dict(d: Dictionary) -> void:
	claimed = maxi(0, int(d.get("n", 0)))
	last_day = int(d.get("day", -1))
	_quote = -1.0
	_was_ready = ready()


func reset() -> void:
	claimed = 0
	last_day = -1
	_quote = -1.0
	_was_ready = false


func tick(delta: float) -> void:
	_check_t += delta
	if _check_t < CHECK_S:
		return
	_check_t = 0.0
	var r: bool = ready()
	if r != _was_ready:
		_was_ready = r
		if r:
			print("[gift] ready: day %d of %d" % [day_index() + 1, days()])
		_emit_changed()


# ================================================================ public (Game delegates here)
## Days on the card (7).
func days() -> int:
	return _minutes().size()


## The card's next day to claim, 0-based.
func day_index() -> int:
	return claimed % maxi(1, days())


## A gift was claimed on today's date (or on a later one: the clock moved back).
func claimed_today() -> bool:
	return last_day >= 0 and _today() <= last_day


## Today's gift waits for its CLAIM.
func ready() -> bool:
	if game == null or days() <= 0 or not _allowed() or not game.is_tutorial_done():
		return false
	# Visit mode: a friend's dhaba is on screen, the gift waits at home.
	if game.has_method("visiting") and bool(game.call("visiting")):
		return false
	if float(game.get("free_play_s")) < float(_cfg("after_free_play_s")):
		return false
	return not claimed_today()


## What day `k` of the card pays now.
func reward(k: int) -> float:
	var m: Array = _minutes()
	if k < 0 or k >= m.size() or game == null:
		return 0.0
	var rate: float = maxf(float(game.reward_rate_per_min()), float(_cfg("rate_floor")))
	return _nice(rate * float(m[k]))


## {ready, day (0-based, next to claim), days, claimed_today, total,
## rewards: [amount per day now]}. Today's amount is kept as shown, so CLAIM
## pays the number on the card.
func state() -> Dictionary:
	var rewards: Array = []
	for k in days():
		rewards.append(reward(k))
	var r: bool = ready()
	if r and days() > 0:
		_quote = float(rewards[day_index()])
		_quote_n = claimed
	return {"ready": r, "day": day_index(), "days": days(), "claimed_today": claimed_today(), "total": claimed,
			"rewards": rewards, "star_day": star_day()}


## Year one, Stage 3: the card's day (0-based) that also brings a recipe star
## while stars run (economy year.stars.salaam_day, 1-based), else -1.
func star_day() -> int:
	if game == null or not game.has_method("year_stars_on") or not bool(game.call("year_stars_on")):
		return -1
	var y: Variant = (game.get("eco") as Dictionary).get("year", {}) if game.get("eco") is Dictionary else {}
	var st: Variant = (y as Dictionary).get("stars", {}) if y is Dictionary else {}
	var d: int = int((st as Dictionary).get("salaam_day", 4)) if st is Dictionary else 4
	return clampi(d - 1, 0, maxi(0, days() - 1))


## Pays today's gift; 0 when none is ready.
func claim() -> float:
	if not ready():
		return 0.0
	var k: int = day_index()
	var amt: float = _quote if (_quote > 0.0 and _quote_n == claimed) else reward(k)
	if amt <= 0.0:
		return 0.0
	claimed += 1
	last_day = _today()
	_quote = -1.0
	_was_ready = false
	game.add_reward(amt, "daily_gift")
	# Year one, Stage 2 (owner 17 Dec: the gift becomes Rani's morning salaam):
	# the card's last day also brings a staff gift (+STAFF_GIFT loyalty).
	if k == days() - 1 and game.has_method("staff_gift"):
		game.staff_gift(STAFF_GIFT)
	# Stage 3: the star day also fills the next recipe star of the least-starred dish.
	last_star = ""
	if k == star_day() and game.has_method("stars_gift"):
		last_star = str(game.stars_gift())
	Analytics.event("daily_gift", {"day": k + 1, "total": claimed, "amount": amt})
	print("[gift] claimed day %d of %d: %.2f (total %d)" % [k + 1, days(), amt, claimed])
	_emit_changed()
	game.save_game()
	return amt


## Debug / tests: pin the clock at `unix` (<= 0 unpins); counts as --date.
func debug_now(unix: int) -> void:
	_pin = unix if unix > 0 else -1
	_debug_allow = true
	_was_ready = ready()


# ================================================================ helpers
func _allowed() -> bool:
	if not OS.is_debug_build():
		return true
	if _args_none:
		return false
	return _args_allow or _debug_allow


func _emit_changed() -> void:
	if game != null and game.has_signal("gift_changed"):
		game.emit_signal("gift_changed")


func _gdef() -> Dictionary:
	var e: Variant = game.get("eco") if game != null else null
	if e is Dictionary:
		var s: Variant = (e as Dictionary).get("daily_gift", null)
		if s is Dictionary:
			return s
	return {}


func _cfg(key: String) -> Variant:
	var d: Dictionary = _gdef()
	return d[key] if d.has(key) else DEF[key]


func _minutes() -> Array:
	var v: Variant = _gdef().get("minutes", null)
	return v if v is Array else []


func _now() -> int:
	if _pin > 0:
		return _pin
	if game != null and game.has_method("now_unix"):
		return int(game.call("now_unix"))
	return int(Time.get_unix_time_from_system())


## The local calendar day of now as a day number (days since 1970, local).
func _today() -> int:
	var local: int = _now() + int(Time.get_time_zone_from_system().get("bias", 0)) * 60
	return int(floor(float(local) / 86400.0))


## = Game._nice: rounds to 2 significant figures (1234 -> 1200).
static func _nice(v: float) -> float:
	if v <= 0.0:
		return 0.0
	var mag: float = pow(10.0, floorf(log(v) / log(10.0)) - 1.0)
	return roundf(v / mag) * mag
