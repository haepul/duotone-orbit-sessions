extends Node2D
const FIRE=Color("#ff7057")
const ICE=Color("#5abaff")
const COLORS=[FIRE,ICE,Color("#c8a6ff")]
var chart
var idx=0
var song_time=0.
var trail=[]
var tags=[]
var front=Color("#111d2b")
var palette=[Color("#111e2e"),Color("#112726"),Color("#271d32")]
var art=0
var cp=Vector2.ZERO
var zoom=1.
var spin=0.
var cam_offset=Vector2.ZERO
var cam_mode="Player"
var cam_floor=0
var event_idx=0
var map_pack
var map_entry=""
var background:Texture2D
var bg_tint=Color.WHITE
var flash={}
var motion={}
var font:Font

func reset(c,design,pack,entry):
	chart=c;art=design;map_pack=pack;map_entry=entry
	trail.clear();tags.clear();idx=0;cp=Vector2.ZERO
	rewind()

func rewind():
	event_idx=0;motion.clear();flash.clear();background=null
	var s=chart.settings
	front=Color.from_string(str(s.get("backgroundColor","")),palette[art%3])
	cam_mode=s.get("relativeTo","Player");cam_floor=0
	var xy=s.get("position",[0,0])
	cam_offset=Vector2(float(xy[0]),-float(xy[1]))
	zoom=clampf(float(s.get("zoom",100))/100.,.03,20.)
	spin=deg_to_rad(float(s.get("rotation",0)))
	set_background(s.get("bgImage",""),s.get("bgImageColor","ffffff"))

func set_background(name,tint):
	bg_tint=Color.from_string(str(tint),Color.WHITE)
	background=null
	if not map_pack or not name:return
	var bytes=map_pack.asset(map_entry,name)
	if bytes.is_empty():return
	var img=Image.new()
	var err=FAILED
	match str(name).get_extension().to_lower():
		"png":err=img.load_png_from_buffer(bytes)
		"jpg","jpeg":err=img.load_jpg_from_buffer(bytes)
		"webp":err=img.load_webp_from_buffer(bytes)
	if err==OK:background=ImageTexture.create_from_image(img)

func set_camera_at(beat):
	if motion.is_empty():return
	var f=clampf((beat-motion.b)/maxf(.0001,motion.d),0.,1.) if motion.d>0 else 1.
	f=chart.curve(f,motion.ease)
	cam_offset=motion.a.lerp(motion.z,f)
	spin=lerpf(motion.r0,motion.r1,f)
	zoom=lerpf(motion.s0,motion.s1,f)

func advance(t,i):
	if not chart:return
	if t<song_time-.01:rewind();trail.clear();tags.clear()
	idx=i;song_time=t
	var beat=chart.beat_at(t)
	while event_idx<chart.scene_events.size() and chart.scene_events[event_idx].beat<=beat:
		var event=chart.scene_events[event_idx]
		var e=event.ev
		match e.eventType:
			"Flash":flash={"b":event.beat,"d":float(e.get("duration",0)),"start":Color.from_string(str(e.get("startColor","ffffff")),Color.WHITE),"end":Color.from_string(str(e.get("endColor","ffffff")),Color.WHITE),"a":float(e.get("startOpacity",100))/100.,"z":float(e.get("endOpacity",0))/100.,"behind":e.get("plane","Foreground")=="Background"}
			"CustomBackground":
				front=Color.from_string(str(e.get("color",front.to_html(false))),front)
				set_background(e.get("bgImage",""),e.get("imageColor","ffffff"))
			"MoveCamera":
				set_camera_at(event.beat)
				cam_mode=e.get("relativeTo",cam_mode);cam_floor=int(e.floor)
				var p=e.get("position",[null,null])
				var dest=Vector2(float(p[0]) if p[0]!=null else cam_offset.x,-float(p[1]) if p[1]!=null else cam_offset.y)
				motion={"b":event.beat,"d":float(e.get("duration",0)),"a":cam_offset,"z":dest,"r0":spin,"r1":deg_to_rad(float(e.rotation)) if e.get("rotation")!=null else spin,"s0":zoom,"s1":clampf(float(e.zoom)/100.,.03,20.) if e.get("zoom")!=null else zoom,"ease":e.get("ease","Linear")}
		event_idx+=1
	set_camera_at(beat)
	var ts=chart.tiles
	var j=idx
	if j>0 and t<ts[j].t:j-=1
	elif j+1<ts.size() and t>=ts[j+1].t:j+=1
	cp=ts[j].p
	if j+1<ts.size():
		var n=ts[j+1]
		var from=cp if j==0 or n.wait else (ts[j-1].p+cp)*.5
		var to=n.p if j+2>=ts.size() or ts[j+2].wait else (cp+n.p)*.5
		var start=chart.time_at(ts[j].beat+n.wait)
		var f=clampf((t-start)/maxf(.001,n.t-start),0.,1.)
		cp=from.lerp(cp,f).lerp(cp.lerp(to,f),f)
	if cam_mode=="Global":cp=Vector2.ZERO
	elif cam_mode!="Player":cp=ts[chart.floor_map[clampi(cam_floor,0,chart.floor_map.size()-1)]].p
	cp+=cam_offset
	if trail.is_empty() or t>trail.back()[0]+.003:trail.append([t,chart.bodies(i,t)])
	while not trail.is_empty() and trail[0][0]<t-.32:trail.pop_front()
	while not tags.is_empty() and tags[0][0]<t-.48:tags.pop_front()
	queue_redraw()

func project(p):
	return Vector2(576,333)+(p-cp).rotated(spin)*64./maxf(.03,zoom)

func tag(label,good):
	tags.append([song_time,chart.tiles[idx].p,label,good])

func draw_flash(behind):
	if flash.is_empty() or flash.behind!=behind:return
	var f=(chart.beat_at(song_time)-flash.b)/maxf(.001,flash.d)
	if f<0 or f>=1:return
	var c=flash.start.lerp(flash.end,f)
	c.a=clampf(lerpf(flash.a,flash.z,f),0.,1.)
	draw_rect(Rect2(0,0,1152,648),c)

func _draw():
	if not chart:return
	draw_rect(Rect2(0,0,1152,648),front)
	if background:draw_texture_rect(background,Rect2(0,0,1152,648),false,bg_tint)
	elif not chart.settings.has("backgroundColor"):
		var dot=front.lightened(.105)
		for x in range(-1,32):
			for y in range(-1,19):draw_circle(Vector2(x*40-fmod(cp.x*5,40),y*40-fmod(cp.y*5,40)),.9,dot)
	draw_flash(true)
	var tiles=chart.tiles
	var beat=chart.beat_at(song_time)
	for i in range(maxi(idx-30,0),mini(idx+62,tiles.size())):
		var tile=tiles[i]
		var sampled=chart.track_at(i,beat)
		var alpha=clampf(sampled.get("alpha",1.),0,1)
		if alpha<.004:continue
		var p=tile.p
		var tile_pos=p+Vector2(sampled.get("x",0.),sampled.get("y",0.))
		var tile_angle=sampled.get("angle",0.)
		var tile_scale=sampled.get("scale",1.)
		if absf(tile_scale)<.001:continue
		var before=tiles[i-1].p if i>0 else 2*p-tiles[1].p
		var after=tiles[i+1].p if i+1<tiles.size() else 2*p-before
		var a=(before+p)*.5;var b=(p+after)*.5
		var u=(p-before).normalized();var v=(after-p).normalized()
		# Midspins can place consecutive input tiles at the same world position.
		if u.is_zero_approx():u=v if not v.is_zero_approx() else Vector2.RIGHT;a=p-u*.5
		if v.is_zero_approx():v=u;b=p+v*.5
		var n=u.orthogonal()*.35;var m=v.orthogonal()*.35
		var joint=(n+m).normalized()
		joint*=minf(.57,.35/maxf(.1,joint.dot(n.normalized())))
		var corners=[a-n,p-joint,b-m,b+m,p+joint,a+n]
		if u.dot(v)>.999:corners=[a-n,b-m,b+m,a+n]
		elif u.dot(v)<-.999:corners=[a-n,p+u*.35-n,p+u*.35+n,a+n]
		var pts=PackedVector2Array()
		for pt in corners:pts.append(project(tile_pos+(pt-p).rotated(tile_angle)*tile_scale))
		var col=sampled.get("color",tile.tint)
		if i<=idx and idx>0:col=col.lerp(Color.WHITE,.6+.38*exp(-maxf(0,song_time-tile.t)*3))
		col.a*=alpha
		# The two joined half-tiles have a known strip topology even at acute bends.
		if pts.size()==4:
			draw_primitive(pts,PackedColorArray([col]),PackedVector2Array())
		else:
			draw_primitive(PackedVector2Array([pts[0],pts[1],pts[4],pts[5]]),PackedColorArray([col]),PackedVector2Array())
			draw_primitive(PackedVector2Array([pts[1],pts[2],pts[3],pts[4]]),PackedColorArray([col]),PackedVector2Array())
		pts.append(pts[0]);draw_polyline(pts,col.darkened(.25),1.,true)
		if tile.mark!="":
			var mark={"Twirl":"↻","Checkpoint":"⚑","Hold":"Ⅱ","Multitap":"×2"}.get(tile.mark,"•")
			draw_string(font,project(tile_pos)+Vector2(-13,5),mark,HORIZONTAL_ALIGNMENT_CENTER,26,18,col.darkened(.64))
	if trail.is_empty():return
	var bodies=trail.back()[1]
	var center=project(bodies[0][1])
	var rad=center.distance_to(project(bodies[1][1]))
	for k in range(48):
		draw_arc(center,rad,k*TAU/48.,(k+.4)*TAU/48.,3,Color(COLORS[bodies[0][0]],.48),1.4,true)
	for body in bodies:
		var line=PackedVector2Array()
		var widths=[]
		for fr in trail:
			for bp in fr[1]:
				if bp[0]!=body[0]:continue
				var pt=project(bp[1])
				if line.size()>0 and line[-1].distance_to(pt)>100/maxf(.03,zoom):line.clear();widths.clear()
				if line.is_empty() or line[-1].distance_to(pt)>.08:
					line.append(pt);widths.append(clampf(1.-(song_time-fr[0])/.32,0,1))
		if line.size()>1:
			var left=PackedVector2Array()
			var right=PackedVector2Array()
			var gradient=PackedColorArray()
			for k in range(line.size()):
				var normal=(line[mini(k+1,line.size()-1)]-line[maxi(k-1,0)]).normalized().orthogonal()
				var offset=normal*15./zoom*widths[k]
				left.append(line[k]+offset);right.append(line[k]-offset)
				gradient.append(Color(COLORS[body[0]],.9*widths[k]))
			# Draw adjacent triangles separately so a tight turn never self-intersects.
			for k in range(1,line.size()):
				draw_primitive(PackedVector2Array([left[k-1],right[k-1],left[k]]),PackedColorArray([gradient[k-1],gradient[k-1],gradient[k]]),PackedVector2Array())
				draw_primitive(PackedVector2Array([right[k-1],right[k],left[k]]),PackedColorArray([gradient[k-1],gradient[k],gradient[k]]),PackedVector2Array())
	for body in bodies:draw_circle(project(body[1]),20./zoom,COLORS[body[0]],true,-1,true)
	for entry in tags:
		var age=song_time-entry[0]
		var at=project(entry[1])+Vector2(-75,-38-age*30)
		draw_string(font,at,entry[2],HORIZONTAL_ALIGNMENT_CENTER,150,18,Color(Color("#b9f48b") if entry[3] else FIRE,clampf(2.-age*4,0.,1.)))
	draw_flash(false)

