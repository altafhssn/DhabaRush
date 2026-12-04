extends SceneTree
## Audit 4 Dec 2026 (A1, A2): the save keeps a backup, and a damaged save or a
## save from another version never wipes the player's progress. Run in a QA
## slot only (never on the real project or the real save):
##   build/tools/gdtest.sh SLOT tools/save/save_backup_test.gd LOG 120
## With -- --leave-damaged it ends with a damaged save and a good backup on
## disk (cash 3333), so the next launch can be checked to load the backup.
## The storage-full case needs a full disk and is run by hand (see the commit).

const SAVE := "user://save3.json"
const BAK := SAVE + ".bak"
const BROKEN := SAVE + ".broken"

var fails := 0
var game: Node


func ok(name: String, cond: bool, extra: String = "") -> void:
	var line: String = ("PASS " if cond else "FAIL ") + name + ((" | " + extra) if extra != "" else "")
	print(line)
	printerr(line)
	if not cond:
		fails += 1


func put(path: String, text: String) -> void:
	var f: FileAccess = FileAccess.open(path, FileAccess.WRITE)
	f.store_string(text)
	f.close()


func text(path: String) -> String:
	return FileAccess.get_file_as_string(path) if FileAccess.file_exists(path) else ""


func cash_on_disk(path: String) -> float:
	var d: Variant = JSON.parse_string(text(path))
	return float((d as Dictionary).get("cash", -1.0)) if d is Dictionary else -1.0


func reload() -> bool:
	game.call("_reset_state")
	return bool(game.call("load_game"))


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	game = root.get_node("Game")
	await process_frame
	ok("Game loaded and may save (a QA slot)", bool(game.get("_loaded")) and not bool(game.call("save_locked")))

	game.call("debug_set_cash", 1111.0)
	game.call("save_game")
	var good1: String = text(SAVE)
	game.call("debug_set_cash", 2222.0)
	game.call("save_game")
	ok("the save before the last one is kept as .bak", text(BAK) == good1 and cash_on_disk(SAVE) == 2222.0,
			"bak cash %s, save cash %s" % [cash_on_disk(BAK), cash_on_disk(SAVE)])
	ok("no temp file left behind", not FileAccess.file_exists(SAVE + ".tmp"))

	var bak_now: String = text(BAK)
	put(SAVE, "{\"v\":3,\"cash\":12")
	ok("a damaged save -> the backup loads", reload() and is_equal_approx(float(game.get("cash")), 1111.0),
			"cash %s" % game.get("cash"))
	ok("the damaged file is kept aside, not overwritten", text(BROKEN) == "{\"v\":3,\"cash\":12" and not FileAccess.file_exists(SAVE))
	game.call("save_game")
	ok("the next save is good and keeps the good backup", cash_on_disk(SAVE) == 1111.0 and text(BAK) == bak_now)

	put(SAVE, "{\"v\":3,\"cash\":7")
	game.call("save_game")
	ok("a save damaged while the game runs never becomes the backup", text(BAK) == bak_now and cash_on_disk(SAVE) == 1111.0)

	put(SAVE, JSON.stringify({"v": 99, "cash": 5}))
	put(BAK, "garbage")
	ok("another save version and a bad backup -> a fresh game", not reload())
	ok("the other-version file is kept aside", cash_on_disk(BROKEN) == 5.0 and not FileAccess.file_exists(SAVE))

	put(BAK, good1)
	ok("no save but a backup -> still a fresh game (tools delete save3.json)", not reload())

	game.call("wipe_save")
	ok("wipe_save deletes the backup too", not FileAccess.file_exists(BAK) and FileAccess.file_exists(SAVE))

	if OS.get_cmdline_user_args().has("--leave-damaged"):
		game.call("debug_set_cash", 3333.0)
		game.call("save_game")
		game.call("debug_set_cash", 4444.0)
		game.call("save_game")
		put(SAVE, "{\"v\":3,\"ca")
		DirAccess.remove_absolute(ProjectSettings.globalize_path(BROKEN))
		ok("left on disk: a damaged save, a backup with cash 3333", cash_on_disk(BAK) == 3333.0 and cash_on_disk(SAVE) == -1.0)

	print("SAVE_BACKUP_TEST fails=%d" % fails)
	printerr("SAVE_BACKUP_TEST fails=%d" % fails)
	quit(fails)
