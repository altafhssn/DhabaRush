# Port map: every game script, its JS module and exported class

Generated 23 Nov 2026 from commit 4d42830. A file without `class_name` exports its CamelCase
file name (and `default`). Autoload scripts export `<Name>Autoload`; game code uses the
instance (`Game`, `Refs` ...) from `web/src/game/autoload.js`, which also mirrors the class's
static constants and functions onto the instance (so `Game.SOME_CONST` works as in GDScript).

Added by hand 29 Nov 2026 (friend visits, step 1; the Godot files were not committed yet, base
df58165): `visits.gd`, `visits_http.gd`, `visits_platform.gd`, `visit_card.gd`.
Step 2, same day: `visit_hud.gd`.
Step 3, same day: `neighbours_popup.gd`.

| GDScript | JS module | Export | Extends | Note |
| --- | --- | --- | --- | --- |
| scripts/autoload/ads.gd | web/src/game/autoload/ads.js | AdsAutoload | Node | autoload instance `Ads` (import from game/autoload.js) |
| scripts/autoload/analytics.gd | web/src/game/autoload/analytics.js | AnalyticsAutoload | Node | autoload instance `Analytics` (import from game/autoload.js) |
| scripts/autoload/fx.gd | web/src/game/autoload/fx.js | FxAutoload | Node | autoload instance `Fx` (import from game/autoload.js) |
| scripts/autoload/game.gd | web/src/game/autoload/game.js | GameAutoload | Node | autoload instance `Game` (import from game/autoload.js) |
| scripts/autoload/iap.gd | web/src/game/autoload/iap.js | IapAutoload | Node | autoload instance `Iap` (import from game/autoload.js) |
| scripts/autoload/loc.gd | web/src/game/autoload/loc.js | LocAutoload | Node | autoload instance `Loc` (import from game/autoload.js) |
| scripts/autoload/refs.gd | web/src/game/autoload/refs.js | RefsAutoload | Node | autoload instance `Refs` (import from game/autoload.js) |
| scripts/autoload/sfx.gd | web/src/game/autoload/sfx.js | SfxAutoload | Node | autoload instance `Sfx` (import from game/autoload.js) |
| scripts/v3/core/baraat_event.gd | web/src/game/v3/core/baraat_event.js | BaraatEvent | RefCounted | no class_name |
| scripts/v3/core/daily_gift.gd | web/src/game/v3/core/daily_gift.js | DailyGift | RefCounted | no class_name |
| scripts/v3/core/daily_special.gd | web/src/game/v3/core/daily_special.js | DailySpecial | RefCounted | no class_name |
| scripts/v3/core/delegation.gd | web/src/game/v3/core/delegation.js | Delegation | RefCounted | no class_name |
| scripts/v3/core/fmt.gd | web/src/game/v3/core/fmt.js | Fmt | RefCounted |  |
| scripts/v3/core/funnel.gd | web/src/game/v3/core/funnel.js | Funnel | RefCounted | no class_name |
| scripts/v3/core/gfx_quality.gd | web/src/game/v3/core/gfx_quality.js | GfxQuality | RefCounted | no class_name |
| scripts/v3/core/haptics.gd | web/src/game/v3/core/haptics.js | Haptics | Node | no class_name |
| scripts/v3/core/night_watch.gd | web/src/game/v3/core/night_watch.js | NightWatch | RefCounted | no class_name |
| scripts/v3/core/staff_records.gd | web/src/game/v3/core/staff_records.js | StaffRecords | RefCounted | no class_name |
| scripts/v3/core/recipe_stars.gd | web/src/game/v3/core/recipe_stars.js | RecipeStars | RefCounted | no class_name |
| scripts/v3/core/hotel.gd | web/src/game/v3/core/hotel.js | Hotel | RefCounted | no class_name |
| scripts/v3/core/izzat.gd | web/src/game/v3/core/izzat.js | Izzat | RefCounted | no class_name |
| scripts/v3/core/branch.gd | web/src/game/v3/core/branch.js | Branch | RefCounted | no class_name |
| scripts/v3/core/year.gd | web/src/game/v3/core/year.js | Year | RefCounted | no class_name |
| scripts/v3/core/offers.gd | web/src/game/v3/core/offers.js | Offers | RefCounted | no class_name |
| scripts/v3/core/readout.gd | web/src/game/v3/core/readout.js | Readout | RefCounted | no class_name |
| scripts/v3/core/story.gd | web/src/game/v3/core/story.js | Story | RefCounted | no class_name |
| scripts/v3/core/visits.gd | web/src/game/v3/core/visits.js | Visits | RefCounted | no class_name |
| scripts/v3/core/visits_http.gd | web/src/game/v3/core/visits_http.js | VisitsHttp | Node | no class_name |
| scripts/v3/core/visits_platform.gd | web/src/game/v3/core/visits_platform.js | VisitsPlatform | RefCounted | no class_name |
| scripts/v3/fx/cash_burst.gd | web/src/game/v3/fx/cash_burst.js | CashBurst | Node3D |  |
| scripts/v3/fx/fx_math.gd | web/src/game/v3/fx/fx_math.js | FxMath | RefCounted |  |
| scripts/v3/fx/fx_model.gd | web/src/game/v3/fx/fx_model.js | FxModel | RefCounted |  |
| scripts/v3/fx/fx_particles_2d.gd | web/src/game/v3/fx/fx_particles_2d.js | FxParticles2D | Node2D |  |
| scripts/v3/fx/fx_ring.gd | web/src/game/v3/fx/fx_ring.js | FxRing | Node2D |  |
| scripts/v3/fx/fx_ring_pool.gd | web/src/game/v3/fx/fx_ring_pool.js | FxRingPool | Node2D |  |
| scripts/v3/fx/fx_shine.gd | web/src/game/v3/fx/fx_shine.js | FxShine | Node2D |  |
| scripts/v3/fx/fx_tex.gd | web/src/game/v3/fx/fx_tex.js | FxTex | RefCounted |  |
| scripts/v3/fx/radial_timer.gd | web/src/game/v3/fx/radial_timer.js | RadialTimer | MeshInstance3D |  |
| scripts/v3/fx/reward_burst.gd | web/src/game/v3/fx/reward_burst.js | RewardBurst | Node2D |  |
| scripts/v3/fx/sale_numbers.gd | web/src/game/v3/fx/sale_numbers.js | SaleNumbers | Node3D |  |
| scripts/v3/fx/spend_stream.gd | web/src/game/v3/fx/spend_stream.js | SpendStream | Node2D | no class_name |
| scripts/v3/fx/target_marker.gd | web/src/game/v3/fx/target_marker.js | TargetMarker | Node3D |  |
| scripts/v3/fx/world_juice.gd | web/src/game/v3/fx/world_juice.js | WorldJuice | Node | no class_name |
| scripts/v3/main3.gd | web/src/game/v3/main3.js | Main3 | Node3D |  |
| scripts/v3/monetization/ad_backend_base.gd | web/src/game/v3/monetization/ad_backend_base.js | AdBackendBase | Node | no class_name |
| scripts/v3/monetization/ad_backend_stub.gd | web/src/game/v3/monetization/ad_backend_stub.js | AdBackendStub | "res://scripts/v3/monetization/ad_backend_base.gd" | no class_name |
| scripts/v3/monetization/analytics_map.gd | web/src/game/v3/monetization/analytics_map.js | AnalyticsMap | RefCounted | no class_name |
| scripts/v3/monetization/monetization_config.gd | web/src/game/v3/monetization/monetization_config.js | MonetizationConfig | RefCounted | no class_name |
| scripts/v3/monetization/store_backend_base.gd | web/src/game/v3/monetization/store_backend_base.js | StoreBackendBase | Node | no class_name |
| scripts/v3/monetization/store_backend_stub.gd | web/src/game/v3/monetization/store_backend_stub.js | StoreBackendStub | "res://scripts/v3/monetization/store_backend_base.gd" | no class_name |
| scripts/v3/story/father_visits.gd | web/src/game/v3/story/father_visits.js | FatherVisits | Node |  |
| scripts/v3/tutorial/dialogue_box.gd | web/src/game/v3/tutorial/dialogue_box.js | DialogueBox | CanvasLayer |  |
| scripts/v3/tutorial/director.gd | web/src/game/v3/tutorial/director.js | Director | Node |  |
| scripts/v3/tutorial/hand_pointer.gd | web/src/game/v3/tutorial/hand_pointer.js | HandPointer | CanvasLayer |  |
| scripts/v3/tutorial/hint_chip.gd | web/src/game/v3/tutorial/hint_chip.js | HintChip | CanvasLayer |  |
| scripts/v3/tutorial/munshi_bust.gd | web/src/game/v3/tutorial/munshi_bust.js | MunshiBust | Control |  |
| scripts/v3/tutorial/munshi_notes.gd | web/src/game/v3/tutorial/munshi_notes.js | MunshiNotes | Node |  |
| scripts/v3/tutorial/react_chip.gd | web/src/game/v3/tutorial/react_chip.js | ReactChip | "res://scripts/v3/tutorial/hint_chip.gd" | no class_name |
| scripts/v3/tutorial/script_lines.gd | web/src/game/v3/tutorial/script_lines.js | ScriptLines | RefCounted |  |
| scripts/v3/ui/ad_bubble.gd | web/src/game/v3/ui/ad_bubble.js | AdBubble | Control |  |
| scripts/v3/ui/bottleneck_meter.gd | web/src/game/v3/ui/bottleneck_meter.js | BottleneckMeter | Control |  |
| scripts/v3/ui/build_site_tag.gd | web/src/game/v3/ui/build_site_tag.js | BuildSiteTag | UiWorldTag |  |
| scripts/v3/ui/build_tag.gd | web/src/game/v3/ui/build_tag.js | BuildTag | UiWorldTag |  |
| scripts/v3/ui/consent_card.gd | web/src/game/v3/ui/consent_card.js | ConsentCard | Control | no class_name |
| scripts/v3/ui/daftar.gd | web/src/game/v3/ui/daftar.js | Daftar | Control |  |
| scripts/v3/ui/event_button.gd | web/src/game/v3/ui/event_button.js | EventButton | Control |  |
| scripts/v3/ui/event_panel.gd | web/src/game/v3/ui/event_panel.js | EventPanel | UiFullPanel | no class_name |
| scripts/v3/ui/galla_panel.gd | web/src/game/v3/ui/galla_panel.js | GallaPanel | StaffPanel |  |
| scripts/v3/ui/gift_popup.gd | web/src/game/v3/ui/gift_popup.js | GiftPopup | Control | no class_name |
| scripts/v3/ui/year_chip.gd | web/src/game/v3/ui/year_chip.js | YearChip | Control | no class_name |
| scripts/v3/ui/year_popup.gd | web/src/game/v3/ui/year_popup.js | YearPopup | Control | no class_name |
| scripts/v3/ui/team_popup.gd | web/src/game/v3/ui/team_popup.js | TeamPopup | Control | no class_name; inner class Hearts exported beside it |
| scripts/v3/ui/hotel_popup.gd | web/src/game/v3/ui/hotel_popup.js | HotelPopup | Control | no class_name |
| scripts/v3/ui/izzat_popup.gd | web/src/game/v3/ui/izzat_popup.js | IzzatPopup | Control | no class_name; inner class Pips exported beside it |
| scripts/v3/ui/branch_popup.gd | web/src/game/v3/ui/branch_popup.js | BranchPopup | Control | no class_name |
| scripts/v3/ui/review_popup.gd | web/src/game/v3/ui/review_popup.js | ReviewPopup | Control | no class_name |
| scripts/v3/ui/hire_slot.gd | web/src/game/v3/ui/hire_slot.js | HireSlot | UiWorldTag |  |
| scripts/v3/ui/hud.gd | web/src/game/v3/ui/hud.js | Hud | CanvasLayer |  |
| scripts/v3/ui/menu_panel.gd | web/src/game/v3/ui/menu_panel.js | MenuPanel | UiFullPanel | no class_name |
| scripts/v3/ui/menu_pop.gd | web/src/game/v3/ui/menu_pop.js | MenuPop | UiWorldTag |  |
| scripts/v3/ui/narrator_face.gd | web/src/game/v3/ui/narrator_face.js | NarratorFace | RefCounted |  |
| scripts/v3/ui/neighbours_popup.gd | web/src/game/v3/ui/neighbours_popup.js | NeighboursPopup | Control | no class_name |
| scripts/v3/ui/next_chip.gd | web/src/game/v3/ui/next_chip.js | NextChip | Control |  |
| scripts/v3/ui/offline_popup.gd | web/src/game/v3/ui/offline_popup.js | OfflinePopup | Control |  |
| scripts/v3/ui/phone_popup.gd | web/src/game/v3/ui/phone_popup.js | PhonePopup | Control |  |
| scripts/v3/ui/promo_popup.gd | web/src/game/v3/ui/promo_popup.js | PromoPopup | Control | no class_name |
| scripts/v3/ui/quick_buy.gd | web/src/game/v3/ui/quick_buy.js | QuickBuy | Control |  |
| scripts/v3/ui/quit_popup.gd | web/src/game/v3/ui/quit_popup.js | QuitPopup | Control | no class_name |
| scripts/v3/ui/rack_tag.gd | web/src/game/v3/ui/rack_tag.js | RackTag | UiWorldTag |  |
| scripts/v3/ui/sdk_notice.gd | web/src/game/v3/ui/sdk_notice.js | SdkNotice | RefCounted |  |
| scripts/v3/ui/seating_panel.gd | web/src/game/v3/ui/seating_panel.js | SeatingPanel | Daftar |  |
| scripts/v3/ui/seats_full_pill.gd | web/src/game/v3/ui/seats_full_pill.js | SeatsFullPill | UiWorldTag |  |
| scripts/v3/ui/settings_popup.gd | web/src/game/v3/ui/settings_popup.js | SettingsPopup | Control |  |
| scripts/v3/ui/staff_panel.gd | web/src/game/v3/ui/staff_panel.js | StaffPanel | UiFullPanel |  |
| scripts/v3/ui/staff_rows.gd | web/src/game/v3/ui/staff_rows.js | StaffRows | RefCounted |  |
| scripts/v3/ui/station_sheet.gd | web/src/game/v3/ui/station_sheet.js | StationSheet | Control |  |
| scripts/v3/ui/table_tag.gd | web/src/game/v3/ui/table_tag.js | TableTag | UiWorldTag |  |
| scripts/v3/ui/task_bar.gd | web/src/game/v3/ui/task_bar.js | TaskBar | Control |  |
| scripts/v3/ui/ui_button.gd | web/src/game/v3/ui/ui_button.js | UiButton | Button |  |
| scripts/v3/ui/ui_full_panel.gd | web/src/game/v3/ui/ui_full_panel.js | UiFullPanel | Control |  |
| scripts/v3/ui/ui_icon.gd | web/src/game/v3/ui/ui_icon.js | UiIcon | Control |  |
| scripts/v3/ui/ui_juice.gd | web/src/game/v3/ui/ui_juice.js | UiJuice | Control |  |
| scripts/v3/ui/ui_kit.gd | web/src/game/v3/ui/ui_kit.js | UiKit | RefCounted |  |
| scripts/v3/ui/ui_level_bar.gd | web/src/game/v3/ui/ui_level_bar.js | UiLevelBar | Control |  |
| scripts/v3/ui/ui_pattern.gd | web/src/game/v3/ui/ui_pattern.js | UiPattern | Control |  |
| scripts/v3/ui/ui_root.gd | web/src/game/v3/ui/ui_root.js | UiRoot | CanvasLayer |  |
| scripts/v3/ui/ui_scroll.gd | web/src/game/v3/ui/ui_scroll.js | UiScroll | Control |  |
| scripts/v3/ui/ui_world_tag.gd | web/src/game/v3/ui/ui_world_tag.js | UiWorldTag | Control |  |
| scripts/v3/ui/vip_popup.gd | web/src/game/v3/ui/vip_popup.js | VipPopup | Control |  |
| scripts/v3/ui/visit_card.gd | web/src/game/v3/ui/visit_card.js | VisitCard | Control | no class_name |
| scripts/v3/ui/visit_hud.gd | web/src/game/v3/ui/visit_hud.js | VisitHud | Control | no class_name |
| scripts/v3/ui/waiter_panel.gd | web/src/game/v3/ui/waiter_panel.js | WaiterPanel | StaffPanel |  |
| scripts/v3/ui/world_note_tag.gd | web/src/game/v3/ui/world_note_tag.js | WorldNoteTag | UiWorldTag | no class_name |
| scripts/v3/world/camera_rig.gd | web/src/game/v3/world/camera_rig.js | CameraRig | Node3D |  |
| scripts/v3/world/character_rig.gd | web/src/game/v3/world/character_rig.js | CharacterRig | Node3D |  |
| scripts/v3/world/construction_site.gd | web/src/game/v3/world/construction_site.js | ConstructionSite | Node3D |  |
| scripts/v3/world/day_night.gd | web/src/game/v3/world/day_night.js | DayNight | Node |  |
| scripts/v3/world/dish_art.gd | web/src/game/v3/world/dish_art.js | DishArt | RefCounted |  |
| scripts/v3/world/event_deco.gd | web/src/game/v3/world/event_deco.js | EventDeco | Node3D | no class_name |
| scripts/v3/world/hotel_node.gd | web/src/game/v3/world/hotel_node.js | HotelNode | Node3D | no class_name |
| scripts/v3/world/festival_deco.gd | web/src/game/v3/world/festival_deco.js | FestivalDeco | Node3D | no class_name |
| scripts/v3/world/fairy_lights.gd | web/src/game/v3/world/fairy_lights.js | FairyLights | Node |  |
| scripts/v3/world/galla_node.gd | web/src/game/v3/world/galla_node.js | GallaNode | Node3D |  |
| scripts/v3/world/gate_board.gd | web/src/game/v3/world/gate_board.js | GateBoard | Node3D | no class_name |
| scripts/v3/world/hoarding_node.gd | web/src/game/v3/world/hoarding_node.js | HoardingNode | Node3D | no class_name |
| scripts/v3/world/layout3.gd | web/src/game/v3/world/layout3.js | Layout3 | RefCounted |  |
| scripts/v3/world/night_glow.gd | web/src/game/v3/world/night_glow.js | NightGlow | RefCounted |  |
| scripts/v3/world/region_look.gd | web/src/game/v3/world/region_look.js | RegionLook | Node3D | no class_name |
| scripts/v3/world/sim.gd | web/src/game/v3/world/sim.js | Sim | Node3D |  |
| scripts/v3/world/staff.gd | web/src/game/v3/world/staff.js | Staff | Node3D |  |
| scripts/v3/world/station_node.gd | web/src/game/v3/world/station_node.js | StationNode | Node3D |  |
| scripts/v3/world/traffic.gd | web/src/game/v3/world/traffic.js | Traffic | Node3D |  |
| scripts/v3/world/traveller.gd | web/src/game/v3/world/traveller.js | Traveller | Node3D |  |
| scripts/v3/world/tv_node.gd | web/src/game/v3/world/tv_node.js | TvNode | Node3D | no class_name |
| scripts/v3/world/waiter.gd | web/src/game/v3/world/waiter.js | Waiter | Node3D |  |
| scripts/v3/world/world_input.gd | web/src/game/v3/world/world_input.js | WorldInput | Node |  |
| scripts/world/models.gd | web/src/game/world/models.js | Models | RefCounted |  |

Autoload order (project.godot, created in this order at boot): Analytics, Ads, Iap, Loc, Sfx, Game, Fx, Refs
