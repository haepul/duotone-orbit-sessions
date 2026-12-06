extends Node2D
const Chart=preload("res://chart.gd")
const Pack=preload("res://packs.gd")
const Stage=preload("res://stage.gd")
const Cover=preload("res://art.gd")
const CREAM=Color("#f3ede3")
const MUTED=Color("#a5b2be")
const CORAL=Color("#ff775d")
const NAVY=Color("#141e29")
const SLUGS=["first-light","switchback","afterimage"]
const GRADES=["입문","중급","고급"]
var levels=[]
var selected=0
var chart
var pack
var entry=""
var stage=Stage.new()
var music=AudioStreamPlayer.new()
var tick=AudioStreamPlayer.new()
var song:AudioStream
var cfg=ConfigFile.new()
var prefs="user://orbit.cfg"
var ui=Control.new()
var regular=SystemFont.new()
var bold=SystemFont.new()
var display_face=SystemFont.new()
var menu_dialog
var mode="library"
var practice=false
var offset=0.
var volume=.8
var allowed=[]
var keymode=0
var capture=false
var t=0.
var base=0.
var wall=0.
var audio_started=false
var latency=0.
var idx=0
var checkpoint=0
var cp_points=0.
var cp_hits=0
var cp_misses=0
var key_down={}
var chord={}
var hold_key=""
var hits=0
var misses=0
var combo=0
var best=0
var points=0.
var count_tick=-1
var guide_index=1
var song_text=""
var alert_text=""
var timing_error=0.
var demo=false

func _ready():
	regular.font_names=PackedStringArray(["Malgun Gothic","Segoe UI"])
	bold.font_names=regular.font_names;bold.font_weight=700
	display_face.font_names=PackedStringArray(["Bahnschrift","Segoe UI"]);display_face.font_weight=700
	cfg.load(prefs)
	practice=cfg.get_value("player","practice",false)
	offset=cfg.get_value("player","offset",0.)
	volume=cfg.get_value("player","volume",.8)
	keymode=cfg.get_value("player","keymode",0)
	allowed=cfg.get_value("player","keys",[])
	add_child(stage);stage.font=regular;stage.visible=false
	add_child(music);add_child(tick);tick.stream=make_tick()
	add_child(ui);ui.size=Vector2(1152,648);ui.mouse_filter=Control.MOUSE_FILTER_IGNORE
	ui.draw.connect(draw_hud)
	for slug in SLUGS:
		levels.append({"src":"res://assets/"+slug+".adofai","entry":"","title":slug.capitalize(),"builtin":true})
	for path in cfg.get_value("library","paths",[]):
		if FileAccess.file_exists(path):add_pack(path,false)
	select_level(0)
	get_window().files_dropped.connect(func(files):if files.size() and mode=="library":import_map(files[0]))
	get_window().focus_exited.connect(func():if mode=="play":pause_game())
	Input.use_accumulated_input=false
	for arg in OS.get_cmdline_user_args()+OS.get_cmdline_args():
		if arg.get_extension().to_lower() in ["adofai","zip"] and FileAccess.file_exists(arg):import_map(arg);break

func make_tick():
	var wav=AudioStreamWAV.new()
	wav.mix_rate=24000;wav.format=AudioStreamWAV.FORMAT_16_BITS
	var bytes=PackedByteArray();bytes.resize(1200)
	for i in range(600):bytes.encode_s16(i*2,int(4500*sin(i*TAU*1050/24000.)*exp(-i/95.)))
	wav.data=bytes
	return wav

func save_prefs():
	for item in [["practice",practice],["offset",offset],["volume",volume],["keymode",keymode],["keys",allowed]]:
		cfg.set_value("player",item[0],item[1])
	cfg.save(prefs)

func info(message):
	var dialog=AcceptDialog.new()
	dialog.title="DUOTONE";dialog.dialog_text=message
	add_child(dialog);dialog.popup_centered(Vector2i(480,160));dialog.visibility_changed.connect(func():if not dialog.visible:dialog.queue_free())

func box(color,r=8):
	var style=StyleBoxFlat.new();style.bg_color=color;style.set_corner_radius_all(r)
	style.content_margin_left=14;style.content_margin_right=14
	return style

func clean_ui():
	for n in ui.get_children():
		ui.remove_child(n);n.queue_free()

func panel(x,y,w,h,color,r=0):
	var p=Panel.new();p.position=Vector2(x,y);p.size=Vector2(w,h);p.mouse_filter=Control.MOUSE_FILTER_IGNORE
	p.add_theme_stylebox_override("panel",box(color,r));ui.add_child(p);return p

func label(msg,x,y,w,h,pt=18,col=CREAM,face=null):
	var l=Label.new();l.text=str(msg);l.position=Vector2(x,y);l.size=Vector2(w,h)
	l.vertical_alignment=VERTICAL_ALIGNMENT_CENTER;l.clip_text=true
	l.add_theme_font_override("font",face if face else regular);l.add_theme_font_size_override("font_size",pt)
	l.add_theme_color_override("font_color",col);ui.add_child(l);return l

func button(msg,x,y,w,h,fn,accent=false):
	var b=Button.new();b.text=msg;b.position=Vector2(x,y);b.size=Vector2(w,h)
	var bg=CORAL if accent else Color("#293545")
	for prop in ["normal","hover","pressed","focus"]:
		var sty=box(bg if prop=="normal" else bg.lightened(.13),7)
		if prop=="focus":sty.draw_center=false;sty.set_border_width_all(2);sty.border_color=CREAM
		b.add_theme_stylebox_override(prop,sty)
	b.add_theme_font_override("font",bold);b.add_theme_font_size_override("font_size",16)
	for state in ["font_color","font_hover_color","font_pressed_color","font_focus_color"]:b.add_theme_color_override(state,NAVY if accent else CREAM)
	b.pressed.connect(fn);ui.add_child(b);return b

func select_level(i):
	var data=levels[i]
	var candidate=Chart.new()
	var archive=null
	var raw=""
	if data.builtin:raw=FileAccess.get_file_as_string(data.src)
	else:
		archive=Pack.new()
		if not archive.open(data.src):info(archive.last_error);return false
		raw=archive.raw(data.entry)
	if not candidate.read(raw):
		info("이 채보를 실행할 수 없습니다.\n"+candidate.error);return false
	var audio:AudioStream
	if data.builtin:audio=load("res://assets/"+SLUGS[i]+".ogg")
	elif candidate.settings.get("songFilename","")!="":audio=archive.decode_audio(data.entry,candidate.settings.songFilename)
	pack=archive;entry=data.entry;selected=i;chart=candidate;song=audio
	levels[i].title=chart.title
	alert_text=""
	if not song:alert_text="음원 없음 · 가이드 비트"
	if chart.warnings.size():alert_text+=("   /   " if alert_text else "")+"간소화 연출 %d종"%chart.warnings.size()
	library()
	return true

func add_pack(path,open_new):
	var reader=Pack.new()
	if not reader.open(path):
		if open_new:info(reader.last_error)
		return
	var first=-1
	for name in reader.entries:
		var found=-1
		for i in range(levels.size()):
			if levels[i].src==path and levels[i].entry==name:found=i;break
		if found<0:
			found=levels.size()
			levels.append({"src":path,"entry":name,"title":path.get_file().get_basename()+" / "+str(name).get_file().get_basename(),"builtin":false})
		if first<0:first=found
	if open_new:
		var paths=cfg.get_value("library","paths",[])
		if path not in paths:paths.append(path);cfg.set_value("library","paths",paths);cfg.save(prefs)
		if not select_level(first):library()

func import_map(path):add_pack(path,true)

func browse():
	var d=FileDialog.new();d.title="채보 가져오기";d.access=FileDialog.ACCESS_FILESYSTEM;d.file_mode=FileDialog.FILE_MODE_OPEN_FILE
	d.use_native_dialog=true;d.filters=PackedStringArray(["*.zip,*.adofai ; 리듬 채보"])
	add_child(d);d.file_selected.connect(func(p):import_map(p);d.queue_free());d.canceled.connect(d.queue_free)
	d.popup_centered_ratio(.76)

func library():
	mode="library";music.stop();stage.hide();clean_ui();queue_redraw()
	var l=levels[selected]
	label("DUOTONE",42,14,320,55,41,CREAM,display_face)
	label("궤도 리듬 스튜디오",255,26,240,31,16,MUTED)
	button("설정",1008,24,103,38,settings_screen)
	panel(42,80,1069,1,Color("#344151"))
	var clip=Control.new();clip.position=Vector2(42,104);clip.size=Vector2(665,280);clip.clip_contents=true;clip.mouse_filter=Control.MOUSE_FILTER_IGNORE;ui.add_child(clip)
	var cover=Cover.new();cover.size=clip.size;cover.variant=selected;cover.mouse_filter=Control.MOUSE_FILTER_IGNORE;clip.add_child(cover)
	label("DUOTONE  /  ORIGINAL" if l.builtin else "CUSTOM  /  IMPORT",62,117,380,36,17,CREAM,display_face)
	label(chart.title,42,395,655,66,52,CREAM,display_face if l.builtin else bold)
	var artist=chart.plain(chart.settings.get("artist","DUOTONE Studio"))
	label("%s    ·    %s BPM    ·    %d 타일"%[artist,str(snappedf(chart.bpm,.01)),chart.tiles.size()-1],45,465,650,34,18,MUTED)
	label("최고 진행률   %d%%"%int(cfg.get_value("records",record_key(),0)),45,504,285,30,17,CREAM)
	label("회전하는 행성이 다음 타일 가운데에 닿을 때 키를 누르세요.",45,532,640,23,15,MUTED)
	button("연주 시작   ▶",42,558,245,58,start_game,true)
	button("연습 모드   "+("ON" if practice else "OFF"),302,558,185,58,func():practice=not practice;save_prefs();library())
	if alert_text:button("호환성 정보",502,558,159,58,func():info(alert_text+"\n"+", ".join(chart.warnings)))
	panel(729,104,382,512,Color("#182331"),11)
	label("트랙 목록",751,121,180,38,22,CREAM,bold)
	label("%02d"%levels.size(),1043,122,44,32,20,MUTED,display_face)
	var scroll=ScrollContainer.new();scroll.position=Vector2(749,176);scroll.size=Vector2(342,339);scroll.horizontal_scroll_mode=ScrollContainer.SCROLL_MODE_DISABLED;ui.add_child(scroll)
	var list=VBoxContainer.new();list.size_flags_horizontal=Control.SIZE_EXPAND_FILL;list.add_theme_constant_override("separation",9);scroll.add_child(list)
	for k in range(levels.size()):
		var row=Button.new()
		var d=levels[k]
		var name=d.title if not d.builtin else ["First Light","Switchback","Afterimage"][k]
		row.text=("●   " if k==selected else "      ")+name
		row.tooltip_text=name;row.clip_text=true;row.alignment=HORIZONTAL_ALIGNMENT_LEFT;row.custom_minimum_size=Vector2(0,59)
		row.add_theme_font_override("font",bold);row.add_theme_font_size_override("font_size",18)
		row.add_theme_color_override("font_color",CORAL if k==selected else CREAM)
		row.add_theme_stylebox_override("normal",box(Color("#344252") if k==selected else Color("#222f3e"),5))
		row.pressed.connect(select_level.bind(k));list.add_child(row)
		if k==selected:scroll.ensure_control_visible.call_deferred(row)
	button("＋  ZIP · 채보 가져오기",749,536,342,55,browse)

func record_key():return str(levels[selected].src+"|"+entry+("|practice" if practice else "|normal")).sha256_text()

func settings_screen():
	mode="settings";clean_ui()
	label("플레이 설정",48,41,650,83,44,CREAM,bold)
	label("입력 오프셋",50,150,260,48,23);label("%+d ms"%int(offset),385,150,160,48,25,CORAL,display_face)
	button("− 5",554,150,90,46,func():offset=clamp(offset-5,-250,250);save_prefs();settings_screen())
	button("＋ 5",656,150,90,46,func():offset=clamp(offset+5,-250,250);save_prefs();settings_screen())
	label("음량",50,220,220,48,23);label("%d%%"%roundi(volume*100),385,220,150,48,25,CORAL,display_face)
	button("−",554,220,90,46,func():volume=clampf(volume-.1,0,1);save_prefs();settings_screen())
	button("＋",656,220,90,46,func():volume=clampf(volume+.1,0,1);save_prefs();settings_screen())
	label("리듬 입력 키",50,290,245,48,23)
	button(["모든 키","선택한 키만","선택한 키 제외"][keymode],385,290,225,48,func():keymode=(keymode+1)%3;save_prefs();settings_screen())
	button("키 편집",625,290,121,48,func():capture=true;settings_screen())
	label("변경할 키를 누르세요 · Esc로 완료" if capture else "등록한 키",50,364,650,40,18,MUTED)
	label(", ".join(allowed) if allowed else "—",50,411,1020,39,20,CREAM)
	label("연주 중 Esc 일시 정지   ·   F11 전체 화면   ·   마우스와 터치 입력 지원",50,495,1030,40,17,MUTED)
	button("곡 선택으로",48,560,190,54,func():capture=false;library(),true)

func now():return Time.get_ticks_usec()/1000000.

func anchor_clock(at):
	base=at;wall=now();t=at;audio_started=false
	latency=AudioServer.get_output_latency()
	music.stop();music.stream=song;music.pitch_scale=chart.pitch
	music.volume_db=linear_to_db(maxf(.00001,volume*float(chart.settings.get("volume",100))/100.))
	tick.volume_db=linear_to_db(maxf(.00001,volume*.7))
	if song and at>=0 and at<song.get_length():
		music.play(at);audio_started=true

func position_now():
	var elapsed=base+(now()-wall)*chart.pitch
	if not audio_started and elapsed>=0 and song and elapsed<song.get_length():
		music.play(maxf(0,elapsed));audio_started=true
	if audio_started and music.playing:
		var audible=music.get_playback_position()+(AudioServer.get_time_since_last_mix()-latency)*chart.pitch
		t=maxf(t,audible)
	else:t=maxf(t,elapsed)
	return t

func start_game(from_cp=false):
	clean_ui();mode="play";stage.show()
	stage.reset(chart,selected,pack,entry)
	idx=checkpoint if from_cp else 0
	if not from_cp:checkpoint=0;cp_hits=0;cp_points=0.;cp_misses=0
	hits=cp_hits if from_cp else 0;points=cp_points if from_cp else 0.;misses=cp_misses if from_cp else 0
	combo=0;best=0;key_down.clear();chord.clear();hold_key="";count_tick=-1
	guide_index=idx+1
	var next=chart.tiles[idx+1]
	var lead=60./next.bpm*clampi(int(chart.settings.get("countdownTicks",4)),0,16)
	anchor_clock(next.t-maxf(.4,lead) if from_cp else minf(0.,next.t-maxf(.4,lead)))
	stage.advance(t,idx);queue_redraw()

func window(tile):return maxf(.001,minf(.165*chart.pitch,60./tile.bpm*minf(60.*tile.margin,tile.sweep*.47)/180.))

func hit(code,release=false):
	if mode!="play" or idx+1>=chart.tiles.size():return
	var cur=position_now()-offset*.001*chart.pitch
	var n=chart.tiles[idx+1]
	if cur<n.t-minf(.4,60./n.bpm*.72) and idx==0:return
	if release:
		chord.erase(code)
		if code!=hold_key:return
		hold_key=""
	elif hold_key!="":return
	if n.wait>0 and cur<chart.time_at(chart.tiles[idx].beat+n.wait):return
	var error=cur-n.t
	if absf(error)>window(n):
		mistake("Too early" if error<0 else "Too late",error>=0 or release)
		return
	if not release:
		chord[code]=1
		if chord.size()<n.taps:return
	timing_error=error/chart.pitch
	idx+=1;hits+=1;combo+=1;best=maxi(best,combo);chord.clear()
	var fraction=absf(error)/window(n)
	points+=1. if fraction<=.23 else (.93 if fraction<=.62 else .67)
	if n.hold:hold_key=code
	if n.cp and idx+1<chart.tiles.size():
		checkpoint=idx;cp_hits=hits;cp_points=points;cp_misses=misses
	if song:
		tick.pitch_scale=1.25;tick.play()
	stage.advance(t,idx);stage.tag("Perfect" if fraction<=.23 else ("Early" if error<0 else "Late"),true)
	if idx+1>=chart.tiles.size():finish(true)

func mistake(msg,advance):
	misses+=1;combo=0;hold_key="";chord.clear()
	if practice:
		if advance:idx+=1
		stage.advance(t,idx);stage.tag(msg,false)
		if idx+1>=chart.tiles.size():finish(true)
	else:finish(false)

func pause_game():
	if mode!="play":return
	position_now();music.stop();tick.stop();mode="pause";key_down.clear();chord.clear()
	overlay("일시 정지","다음 박자를 준비하세요.","계속 연주",resume)

func resume():
	clean_ui();mode="play";anchor_clock(t)
	if hold_key!="":hold_key="regrab"

func finish(clear):
	mode="result";music.stop();tick.stop()
	var pct=roundi(100.*idx/(chart.tiles.size()-1))
	cfg.set_value("records",record_key(),maxi(pct,cfg.get_value("records",record_key(),0)));cfg.save(prefs)
	var detail="%d / %d 타일   ·   정확도 %.1f%%   ·   최고 %d콤보"%[idx,chart.tiles.size()-1,100.*points/maxi(1,hits+misses),best]
	overlay("트랙 클리어" if clear else "궤도 이탈",detail,"다시 연주",start_game)
	if not clear and checkpoint:button("체크포인트부터",461,440,230,45,start_game.bind(true))

func overlay(title,detail,primary,fn):
	clean_ui();panel(0,0,1152,648,Color("#0b111bd9"))
	panel(249,186,654,278,Color("#1d2b3b"),12)
	label(title,284,219,588,69,42,CREAM,bold);label(detail,285,299,590,44,18,MUTED)
	button(primary,284,368,194,54,fn,true);button("곡 선택",493,368,158,54,library)
	queue_redraw()

func _process(_dt):
	if mode!="play":return
	position_now()
	if not song:
		var due=false
		while guide_index<chart.tiles.size() and t>=chart.tiles[guide_index].t:
			guide_index+=1;due=true
		if due:
			tick.pitch_scale=1.25;tick.play()
	var next=chart.tiles[idx+1]
	var counter=ceili((next.t-t)*next.bpm/60.)
	if idx==0 and counter>0 and counter!=count_tick:
		count_tick=counter;tick.pitch_scale=.8;tick.play()
	while mode=="play" and idx+1<chart.tiles.size():
		next=chart.tiles[idx+1]
		if t-offset*.001*chart.pitch<=next.t+window(next)+.038*chart.pitch:break
		mistake("Miss",true)
	if mode=="play":stage.advance(t,idx)
	ui.queue_redraw()
	queue_redraw()

func _input(e):
	if e is InputEventKey:
		if e.echo:return
		var code=OS.get_keycode_string(e.physical_keycode)
		if e.location!=KEY_LOCATION_UNSPECIFIED:code+=(" L" if e.location==KEY_LOCATION_LEFT else " R")
		if capture and e.pressed:
			if e.keycode==KEY_ESCAPE:capture=false
			elif code in allowed:allowed.erase(code)
			else:allowed.append(code)
			save_prefs();settings_screen();get_viewport().set_input_as_handled();return
		if e.keycode==KEY_F11 and e.pressed:
			var win=get_window();win.mode=Window.MODE_WINDOWED if win.mode==Window.MODE_FULLSCREEN else Window.MODE_FULLSCREEN
			get_viewport().set_input_as_handled();return
		if e.keycode==KEY_ESCAPE and e.pressed:
			if mode=="play":pause_game()
			elif mode=="pause":resume()
			elif mode in ["settings","result"]:library()
			get_viewport().set_input_as_handled();return
		if mode in ["result","pause"] and e.keycode==KEY_R and e.pressed:
			start_game();get_viewport().set_input_as_handled();return
		if mode=="play" and e.keycode not in [KEY_ESCAPE,KEY_META,KEY_ALT,KEY_F11]:
			if keymode==1 and code not in allowed or keymode==2 and code in allowed:return
			game_key(code,e.pressed);get_viewport().set_input_as_handled()
	elif mode=="play" and e is InputEventMouseButton and e.button_index==MOUSE_BUTTON_LEFT and e.device!=InputEvent.DEVICE_ID_EMULATION:
		game_key("mouse",e.pressed)
	elif mode=="play" and e is InputEventScreenTouch:game_key("touch"+str(e.index),e.pressed)

func game_key(code,down):
	if down:
		if key_down.has(code):return
		key_down[code]=true
		if hold_key=="regrab":hold_key=code;return
		hit(code)
	else:key_down.erase(code);hit(code,true)

func draw_hud():
	if mode!="play":return
	ui.draw_rect(Rect2(0,0,1152,4),Color("#263241"))
	ui.draw_rect(Rect2(0,0,1152.*idx/(chart.tiles.size()-1),4),CORAL)
	ui.draw_string(bold,Vector2(32,47),chart.title,HORIZONTAL_ALIGNMENT_LEFT,460,22,CREAM)
	ui.draw_string(regular,Vector2(32,76),"연습 모드" if practice else "기본 모드",HORIZONTAL_ALIGNMENT_LEFT,320,15,MUTED)
	ui.draw_string(display_face,Vector2(887,49),"%d ×"%combo,HORIZONTAL_ALIGNMENT_RIGHT,230,32,CREAM)
	ui.draw_string(regular,Vector2(832,77),"%d / %d"%[idx,chart.tiles.size()-1],HORIZONTAL_ALIGNMENT_RIGHT,285,15,MUTED)
	var n=chart.tiles[idx+1]
	if idx==0 and t<n.t-.1:
		var beat=maxi(1,ceili((n.t-t)*n.bpm/60.))
		ui.draw_string(display_face,Vector2(471,215),str(beat),HORIZONTAL_ALIGNMENT_CENTER,210,72,CREAM)
	var hint="홀드 · 키를 누른 채 유지" if hold_key!="" else ("서로 다른 두 키를 함께 입력" if n.taps>1 else "Esc   일시 정지")
	ui.draw_string(regular,Vector2(30,619),hint,HORIZONTAL_ALIGNMENT_LEFT,670,15,MUTED)

