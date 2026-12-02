extends SceneTree

func _initialize() -> void:
	call_deferred("run")

func run() -> void:
	TranslationServer.set_locale("zh_CN")
	var game = root.get_node("Game")
	var story = root.get_node("Story")
	root.get_node("Debug").auto_test_party = false
	root.get_node("Debug").auto_dialog = false
	root.get_node("Debug").no_encounters = true
	root.get_node("Settings").first_mon = true
	game.state.reset_new_game()
	game.flags["night_prologue_done"] = true
	story._auto_went_out = true
	var saves = load("res://scripts/state/save_game.gd")
	saves.enabled = false
	await root.get_node("Transitions").go_to("res://scenes/world/overworld.tscn", "start", true)
	var gate = current_scene.find_child("OakStopTrigger", true, false)
	if gate == null or not gate.ready_to_fire():
		printerr("大木博士拦路事件未就绪")
		quit(1)
		return
	var player = game.get_player()
	player.global_position = gate.global_position + Vector3(0, 0.05, 1.9)
	root.get_node("Transitions").reset_interp(player)
	await physics_frame
	await physics_frame
	player.debug_move = Vector2(0, -1)
	for frame in range(1200):
		await physics_frame
		var hud = get_first_node_in_group("hud")
		if hud != null and hud.is_dialog_open():
			print("TAGCLAW_DIALOGUE=", JSON.stringify(str(hud._dlg._label.text)))
			quit()
			return
	printerr("角色未能触发对白")
	quit(1)
