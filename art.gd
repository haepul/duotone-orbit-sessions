extends Control
var variant=0
var clock=0.
const WARM=Color("#ff745b")
const BLUE=Color("#6cbaff")
var tones=[Color("#293c50"),Color("#265047"),Color("#49364e")]
func _process(delta):
	if is_visible_in_tree():
		clock=fmod(clock+delta,200.)
		queue_redraw()

func _draw():
	var w=size.x;var h=size.y
	var base=tones[variant%3]
	draw_rect(Rect2(Vector2.ZERO,size),base.darkened(.53))
	var c=Vector2(w*.73,h*.48)
	var r=h*.77
	for i in range(36):
		var scale_r=r*(1.-i/37.)
		var col=base.lerp(base.lightened(.11),float(i)/36.)
		draw_circle(c,scale_r,col,true,-1,true)
		if i%2==0:draw_arc(c,scale_r,0,TAU,120,col.darkened(.28),1.,true)
	draw_circle(c,r*.36,base.darkened(.6),true,-1,true)
	draw_arc(c,r*.28,-2.8,1.2,68,Color("#d3d9c9"),2,true)
	draw_circle(c,3,Color("#e9ead9"),true,-1,true)
	var phi=clock*.23+variant*1.84
	var a=c+Vector2.RIGHT.rotated(phi)*r*.62
	var b=c-Vector2.RIGHT.rotated(phi)*r*.62
	draw_arc(c,r*.62,phi-.67,phi,32,WARM,7,true)
	draw_arc(c,r*.62,phi+PI-.67,phi+PI,32,BLUE,7,true)
	draw_circle(a,r*.105,WARM,true,-1,true);draw_circle(b,r*.105,BLUE,true,-1,true)
	for i in range(32):
		var x=16+i*7
		var height=5+absf(sin(i*.63+variant)*cos(i*.23))*22
		draw_line(Vector2(x,h-20),Vector2(x,h-20-height),base.lightened(.56),2)

