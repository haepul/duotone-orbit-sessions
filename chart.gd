extends RefCounted

const DIRS = "RpJEToUqGQHWLxNZFVDYBCMA"
const REL = {"5":72., "6":-72., "7":360./7., "8":-360./7., "9":-30., "h":60., "j":-60., "t":120., "y":-120.}
const TIMING = ["SetSpeed","Twirl","ScaleRadius","ScaleMargin","Pause","Hold","Multitap","MultiPlanet","Checkpoint","SetPlanetRotation"]
const COSMETIC = ["MoveTrack","PositionTrack","RecolorTrack","AnimateTrack","AddDecoration","AddText","MoveDecorations","SetText","SetDefaultText","Bloom","SetFilter","SetFilterAdvanced","ShakeScreen","ScalePlanets","SetHitsound","PlaySound","SetHoldSound","ScreenTile","ScreenScroll","SetFrameRate","SetObject","AddObject","SetTrackImage","HallOfMirrors","SetBackground","SetParticle","AddParticle","EmitParticle","Hide","SetFloorIcon","SetPlanetColor","SetPlanetOpacity","CustomBackground","MoveCamera","Flash","RepeatEvents"]
var tiles: Array = []
var tempos: Array = []
var settings: Dictionary
var warnings: Array = []
var error = ""
var bpm = 100.
var pitch = 1.
var title = ""
var floor_map = []
var scene_events = []
var track_events = []
var track_cache = {}

func warn(s):
	if not warnings.has(s): warnings.append(s)

func fail(s):
	error=s
	return false

func clean_source(src:String) -> String:
	var out=PackedStringArray()
	var quoted=false
	var i=0
	while i<src.length():
		var ch=src[i]
		if quoted and ch=="\\" and i+1<src.length():
			out.append(src.substr(i,2))
			i+=2
			continue
		if ch=='"': quoted=not quoted
		if not quoted and src.substr(i,2)=="//":
			i=src.find("\n",i)
			if i<0: break
			continue
		if not quoted and src.substr(i,2)=="/*":
			i=src.find("*/",i+2)
			if i<0: return ""
			i+=2
			continue
		out.append(ch.replace("\n","\\n").replace("\r","\\r").replace("\t","\\t") if quoted else ch)
		i+=1
	return "".join(out)

func plain(s):
	var re=RegEx.new()
	re.compile("<[^>]*>")
	return re.sub(str(s),"",true).strip_edges()

func read(src:String) -> bool:
	var parser=JSON.new()
	src=src.trim_prefix("\uFEFF")
	if parser.parse(src)!=OK and parser.parse(clean_source(src))!=OK: return fail("채보 JSON 형식 오류 · %d행" % (parser.get_error_line()+1))
	var data=parser.data
	if not data is Dictionary or not data.get("settings",{}) is Dictionary: return fail("채보와 settings 형식을 확인하세요.")
	settings=data.get("settings",{})
	title=plain(settings.get("song","Custom track"))
	bpm=float(settings.get("bpm",100))
	pitch=float(settings.get("pitch",100))/100.
	if bpm<=0 or pitch<=0 or not is_finite(bpm) or not is_finite(pitch): return fail("BPM과 재생 속도가 올바르지 않습니다.")
	if settings.get("requiredMods",[]).size()>0: return fail("별도 모드가 필요한 채보입니다.")
	var angles=data.get("angleData",[])
	if not angles is Array:return fail("angleData를 확인하세요.")
	if angles.is_empty():
		var previous=0.
		for ch in str(data.get("pathData","")):
			if ch=="!": angles.append(999.); continue
			if DIRS.find(ch)>=0: previous=DIRS.find(ch)*15.
			elif ch in REL: previous=fposmod(previous+REL[ch],360)
			else: return fail("알 수 없는 방향 문자 "+ch)
			angles.append(previous)
	if angles.is_empty() or angles.size()>100000:return fail("타일 수를 확인하세요 (1~100,000).")
	var actions=data.get("actions",[])
	if not actions is Array:return fail("actions 형식을 확인하세요.")
	var groups={}
	var conditional={}
	for ev in actions:
		if not ev is Dictionary:return fail("이벤트 형식이 올바르지 않습니다.")
		if ev.get("eventType")=="SetConditionalEvents":
			for key in ev:
				if str(key).ends_with("Tag") and key!="eventTag":
					for tag in str(ev[key]).split(" ",false):conditional[tag]=1
	var timing_tags={}
	for ev in actions:
		if ev.get("eventType") in TIMING:
			for tag in str(ev.get("eventTag","")).split(" ",false):timing_tags[tag]=1
	for ev in actions:
		if ev.get("editorOnly",false) in [true,"Enabled"] or ev.get("active",true) in [false,"Disabled"]:continue
		var fl=int(ev.get("floor",0))
		var kind=str(ev.get("eventType",""))
		if fl<0 or fl>angles.size():return fail("이벤트 타일 번호 오류")
		if ev.get("hitboxType","None")!="None" or ev.get("hitbox",false) in [true,"Enabled"]: return fail("충돌 장식 미지원")
		if kind=="RepeatEvents" and ev.get("tag","") in timing_tags:return fail("판정 이벤트 반복 미지원")
		var conditional_target=false
		for tag in str(ev.get("eventTag","")).split(" ",false):
			if tag in conditional:conditional_target=true
		if conditional_target:
			if kind in TIMING:return fail("조건부 판정 이벤트 미지원 · "+kind)
			warn("조건부 연출");continue
		if kind in ["Bookmark","EditorComment"]:continue
		if kind not in TIMING and kind not in ["ColorTrack","ChangeTrack","SetConditionalEvents"] and kind not in COSMETIC:return fail("동작 미확인 · "+kind)
		if kind in COSMETIC or kind=="SetConditionalEvents":
			if kind not in ["CustomBackground","Flash","MoveCamera","MoveTrack","RecolorTrack"]:warn(kind)
		if not groups.has(fl):groups[fl]=[]
		groups[fl].append(ev)
	var decorations=data.get("decorations",[])
	if not decorations is Array:return fail("decorations 형식을 확인하세요.")
	for deco in decorations:
		if not deco is Dictionary:return fail("장식 형식을 확인하세요.")
		if deco.get("hitboxType","None")!="None" or deco.get("hitbox",false) in [true,"Enabled"]:return fail("충돌 장식 미지원")
	if not decorations.is_empty():warn("장식 레이어")
	var pos=Vector2.ZERO
	var prev=Vector2.LEFT
	var direction=1
	var radius=1.
	var margin=1.
	var ang=0.
	var beat=0.
	var fixed=0
	var moving=1
	var extra=2
	var count=2
	var speeds=[]
	var tint=Color.from_string(str(settings.get("trackColor","a8b7d0")),Color.LIGHT_STEEL_BLUE)
	var rotation=str(settings.get("planetEase","Linear"))
	if float(settings.get("planetEaseParts",1))!=1:return fail("분할 회전 미지원")
	tiles=[{"p":pos,"beat":0.,"t":0.,"hold":false,"taps":1,"cp":false,"tint":tint,"mark":"","wait":0.}]
	for floor_idx in range(angles.size()+1):
		var here=tiles.back()
		floor_map.append(tiles.size()-1)
		var pause_beats=0.
		var hold_beats=0.
		for ev in groups.get(floor_idx,[]):
			var kind=ev.eventType
			match kind:
				"MoveTrack","RecolorTrack":
					var lo=tile_ref(ev.get("startTile"),floor_idx,angles.size())
					var hi=tile_ref(ev.get("endTile"),floor_idx,angles.size())
					track_events.append({"ev":ev,"lo":mini(lo,hi),"hi":maxi(lo,hi),"gap":maxi(1,int(ev.get("gapLength",0))+1),"b":beat+float(ev.get("angleOffset",0))/180.,"order":track_events.size()})
					if kind=="RecolorTrack" and ev.get("trackColorType","Single")!="Single":warn("다색 트랙")
				"SetSpeed":speeds.append([beat+float(ev.get("angleOffset",0))/180.,ev,speeds.size()])
				"Twirl":direction *= -1; here.mark="Twirl"
				"ScaleRadius":radius=float(ev.get("scale",100))/100.
				"ScaleMargin":margin=float(ev.get("scale",100))/100.
				"Pause":pause_beats+=float(ev.get("duration",1))
				"Hold":hold_beats+=2.*float(ev.get("duration",1)); here.hold=true;here.mark="Hold"
				"Multitap":here.taps=2;here.mark="Multitap"
				"Checkpoint":here.cp=true;here.mark="Checkpoint"
				"MultiPlanet":
					count=3 if str(ev.get("planets","")) in ["ThreePlanets","3","3.0"] else 2
					if count==2 and (fixed==2 or moving==2):
						if fixed==2:fixed=0 if moving==1 else 1
						moving=1-fixed;extra=2
				"SetPlanetRotation":
					if int(ev.get("easeParts",1))!=1:return fail("분할 회전 미지원")
					rotation=str(ev.get("ease","Linear"))
				"ColorTrack","ChangeTrack":
					here.tint=Color.from_string(str(ev.get("trackColor","")),tint)
					if ev.get("justThisTile",false) not in [true,"Enabled"]:tint=here.tint
				"CustomBackground","Flash","MoveCamera":
					scene_events.append({"beat":beat+float(ev.get("angleOffset",0))/180., "ev":ev, "order":scene_events.size()})
		if radius<=0 or margin<=0 or pause_beats<0 or hold_beats<0:return fail("유효하지 않은 이벤트 수치")
		if floor_idx==angles.size():break
		var value=angles[floor_idx]
		if typeof(value) not in [TYPE_INT,TYPE_FLOAT] or not is_finite(float(value)):return fail("잘못된 타일 각도")
		if value==999:
			if pause_beats or hold_beats:return fail("중간 회전·정지 조합 미지원")
			var old=pos;pos=prev;prev=old
			var id=fixed;fixed=moving;moving=id
			ang=fposmod(ang+180.,360.);continue
		var exit_angle=fposmod(float(value),360.)
		var tri=60. if count==3 and floor_idx>0 and angles[floor_idx-1]!=999 else 0.
		var sweep=fposmod(direction*(ang+180.-exit_angle)-tri,360.)
		if minf(sweep,360.-sweep)<.0000573:sweep=0. if floor_idx==0 else 360.
		sweep+=hold_beats*180.
		beat+=sweep/180.+pause_beats
		prev=pos; pos+=Vector2.RIGHT.rotated(-deg_to_rad(exit_angle))*radius
		tiles.append({"p":pos,"pivot":prev,"beat":beat,"t":0.,"wait":pause_beats,"sweep":sweep,"angle":exit_angle,"dir":direction,"r":radius,"margin":margin,"fixed":fixed,"moving":moving,"extra":extra,"count":count,"hold":false,"cp":false,"taps":1,"tint":tint,"mark":"","ease":rotation})
		var old_fixed=fixed;fixed=moving;moving=old_fixed if count==2 else extra
		if count==3:extra=old_fixed
		ang=exit_angle
	if tiles.size()<2:return fail("연주 가능한 타일이 없습니다.")
	speeds.sort_custom(func(a,b):return a[0]<b[0] or (a[0]==b[0] and a[2]<b[2]))
	tempos=[[minf(0,speeds[0][0]) if speeds.size() else 0.,0.,bpm]]
	for speed in speeds:
		var ev=speed[1]
		var b=float(ev.get("beatsPerMinute",bpm)) if ev.get("speedType","Bpm")!="Multiplier" else tempos.back()[2]*float(ev.get("bpmMultiplier",1))
		if b<=0:return fail("잘못된 변속 BPM")
		tempos.append([speed[0],time_at(speed[0]),b])
	var offset=float(settings.get("offset",0))*.001-60./bpm-time_at(0)
	for tempo in tempos:tempo[1]+=offset
	for tile in tiles:
		tile.t=time_at(tile.beat)
		tile.bpm=tempo_at(tile.beat-.000000001,0)[2]
	if tiles[0].hold or tiles.back().hold:return fail("시작·끝 홀드 미지원")
	scene_events.sort_custom(func(a,b):return a.beat<b.beat or (a.beat==b.beat and a.order<b.order))
	track_events.sort_custom(func(a,b):return a.b<b.b or (a.b==b.b and a.order<b.order))
	for floor_idx in range(floor_map.size()):
		var tile=tiles[floor_map[floor_idx]]
		if not tile.has("floor"):tile.floor=floor_idx
	return true

func tile_ref(ref,floor_idx,last):
	if not ref is Array or ref.size()<2:return floor_idx
	var origin=0 if ref[1]=="Start" else (last if ref[1]=="End" else floor_idx)
	return clampi(origin+int(ref[0]),0,last)

func sample_lane(lane,beat,default_value):
	var lo=0
	var hi=lane.size()
	while lo<hi:
		var mid=(lo+hi)>>1
		if lane[mid][0]<=beat:lo=mid+1
		else:hi=mid
	if lo==0:return default_value
	var k=lane[lo-1]
	if beat>=k[1]:return k[3]
	return lerp(k[2],k[3],curve(clampf((beat-k[0])/(k[1]-k[0]),0.,1.),k[4]))

func track_at(index,beat):
	var tile=tiles[index]
	if track_events.is_empty():return {}
	var defaults={"x":0.,"y":0.,"angle":0.,"scale":1.,"alpha":1.,"color":tile.tint}
	if not track_cache.has(index):
		var lanes={}
		for spec in track_events:
			if tile.floor<spec.lo or tile.floor>spec.hi or (tile.floor-spec.lo)%spec.gap!=0:continue
			var e=spec.ev
			var target={}
			if e.eventType=="RecolorTrack":
				target.color=Color.from_string(str(e.get("trackColor","")),tile.tint)
			else:
				var xy=e.get("positionOffset",[])
				if xy is Array and xy.size()==2:
					if xy[0]!=null:target.x=float(xy[0])
					if xy[1]!=null:target.y=-float(xy[1])
				if e.get("rotationOffset")!=null:target.angle=deg_to_rad(float(e.rotationOffset))
				if e.get("scale")!=null:
					var scale_value=e.scale[0] if e.scale is Array and e.scale.size()>0 else e.scale
					if scale_value!=null and not scale_value is Array:target.scale=float(scale_value)*.01
				if e.get("opacity")!=null:target.alpha=float(e.opacity)*.01
			for key in target:
				if not lanes.has(key):lanes[key]=[]
				var before=sample_lane(lanes[key],spec.b,defaults[key])
				lanes[key].append([spec.b,spec.b+maxf(0,float(e.get("duration",0))),before,target[key],e.get("ease","Linear")])
		if track_cache.size()>512:track_cache.erase(track_cache.keys()[0])
		track_cache[index]=lanes
	var result={}
	for key in track_cache[index]:result[key]=sample_lane(track_cache[index][key],beat,defaults[key])
	return result

func tempo_at(v,axis):
	var lo=0
	var hi=tempos.size()
	while lo<hi:
		var m=(lo+hi)>>1
		if tempos[m][axis]<=v:lo=m+1
		else:hi=m
	return tempos[maxi(lo-1,0)]

func time_at(b):
	var p=tempo_at(b,0)
	return p[1]+(b-p[0])*60./p[2]

func beat_at(t):
	var p=tempo_at(t,1)
	return p[0]+(t-p[1])*p[2]/60.

func curve(t,type):
	if type=="Linear":return t
	var trans={"Sine":Tween.TRANS_SINE,"Quad":Tween.TRANS_QUAD,"Cubic":Tween.TRANS_CUBIC,"Quart":Tween.TRANS_QUART,"Quint":Tween.TRANS_QUINT,"Expo":Tween.TRANS_EXPO,"Circ":Tween.TRANS_CIRC,"Back":Tween.TRANS_BACK,"Elastic":Tween.TRANS_ELASTIC,"Bounce":Tween.TRANS_BOUNCE}
	var mode=Tween.EASE_IN_OUT if type.begins_with("InOut") else (Tween.EASE_OUT if type.begins_with("Out") else Tween.EASE_IN)
	var name=type.trim_prefix("InOut").trim_prefix("In").trim_prefix("Out")
	return Tween.interpolate_value(0.,1.,t,1.,trans.get(name,Tween.TRANS_LINEAR),mode)

func bodies(i,t):
	var j=mini(i+1,tiles.size()-1)
	var next=tiles[j]
	var progress=maxf(0.,(beat_at(t)-tiles[j-1].beat-next.wait)*180.)
	var arc=next.sweep*curve(clampf(progress/maxf(.00001,next.sweep),0,1),next.ease)+maxf(0.,progress-next.sweep)
	if i==tiles.size()-1:arc=next.sweep
	var theta=deg_to_rad(-next.angle+(arc-next.sweep)*next.dir)
	var result=[[next.fixed,next.pivot],[next.moving,next.pivot+Vector2.RIGHT.rotated(theta)*next.r]]
	if next.count==3:result.append([next.extra,next.pivot+Vector2.RIGHT.rotated(theta-next.dir*PI/3.)*next.r])
	return result

