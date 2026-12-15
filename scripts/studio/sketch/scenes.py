# Crude storyboard scenes for the public sample film: original drawings, no footage, no real people.
# Each scene has 12 variants; the line "boil" (a different wobble seed per frame) and small moves
# give it a hand-animated look. Usage: python3 scripts/studio/sketch/scenes.py <work-dir>
import os, sys, math, random
WORK=sys.argv[1] if len(sys.argv)>1 else "/tmp/sketch"
INK="#1F2A2E"; PAPER="#F4F1EA"; OCHRE="#D9A441"; GREEN="#9DB37A"; DGREEN="#6E8A52"; SKY="#DCE7EA"; WATER="#7FB2C9"; SKIN="#B9865E"; SHIRT="#3E6E8E"; PANEL="#3B4A6B"
W,H=1920,1080
def wrap(body, seed, extra=""):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs><filter id="sk" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="2" seed="{seed}"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>
<pattern id="hatch" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="14" stroke="{INK}" stroke-opacity=".18" stroke-width="3"/></pattern></defs>
<rect width="{W}" height="{H}" fill="{PAPER}"/>
<g filter="url(#sk)" stroke="{INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">{body}</g>{extra}</svg>'''

def person(cx, top, s, mouth=0, arm="down", shirt=SHIRT, cap=True):
    r=60*s
    g=f'<path d="M{cx-170*s} {top+520*s} Q{cx-170*s} {top+250*s} {cx} {top+235*s} Q{cx+170*s} {top+250*s} {cx+170*s} {top+520*s} Z" fill="{shirt}"/>'
    g+=f'<rect x="{cx-22*s}" y="{top+170*s}" width="{44*s}" height="{70*s}" fill="{SKIN}"/>'
    g+=f'<ellipse cx="{cx}" cy="{top+120*s}" rx="{r}" ry="{r*1.18}" fill="{SKIN}"/>'
    if cap: g+=f'<path d="M{cx-r} {top+95*s} Q{cx} {top+20*s} {cx+r} {top+95*s} Z" fill="{OCHRE}"/><path d="M{cx+r*0.4} {top+93*s} L{cx+r*1.55} {top+100*s}" />'
    g+=f'<circle cx="{cx-22*s}" cy="{top+120*s}" r="{5*s}" fill="{INK}"/><circle cx="{cx+22*s}" cy="{top+120*s}" r="{5*s}" fill="{INK}"/>'
    if mouth: g+=f'<ellipse cx="{cx}" cy="{top+170*s}" rx="{14*s}" ry="{9*s*mouth}" fill="{INK}"/>'
    else: g+=f'<path d="M{cx-16*s} {top+168*s} Q{cx} {top+176*s} {cx+16*s} {top+168*s}" fill="none"/>'
    g+=f'<path d="M{cx-40*s} {top+245*s} L{cx} {top+300*s} L{cx+40*s} {top+245*s}" fill="none"/>'
    return g

def panels(x,y,n,w=170,h=95,tilt=18):
    g=""
    for i in range(n):
        px=x+i*(w+18)
        g+=f'<polygon points="{px},{y+tilt} {px+w},{y} {px+w},{y+h} {px},{y+h+tilt}" fill="{PANEL}"/>'
        g+=f'<line x1="{px+w/2}" y1="{y+tilt/2}" x2="{px+w/2}" y2="{y+h+tilt/2}" stroke="#8FA0C0" stroke-width="3"/>'
        g+=f'<line x1="{px+w*0.3}" y1="{y+h+tilt}" x2="{px+w*0.3}" y2="{y+h+tilt+130}"/>'
    return g

def scene(name, seed, v):
    if name=="interview":
        b=f'<rect x="0" y="0" width="{W}" height="620" fill="{SKY}" stroke="none"/><rect x="0" y="620" width="{W}" height="460" fill="{GREEN}" stroke="none"/>'
        b+=panels(1180,300,3,150,85)
        b+=f'<rect x="1260" y="560" width="140" height="170" fill="#C9C3B5"/><path d="M1400 640 L1560 640 L1560 700" fill="none"/><circle cx="1330" cy="600" r="22" fill="{OCHRE}"/>'
        for i in range(6): b+=f'<path d="M{80+i*150} 700 l40 -60 l40 60" fill="none" stroke="{DGREEN}"/>'
        mouth=[0,1,0.5,1,0,0.7][v%6]
        b+=person(760,200,1.55,mouth)
        return wrap(b,seed)
    if name=="paddy":
        b=f'<rect width="{W}" height="{H}" fill="{GREEN}" stroke="none"/>'
        rnd=random.Random(3)
        for x in range(-100,W+200,330):
            b+=f'<path d="M{x} -20 L{x+140} {H+20}" stroke="{DGREEN}" stroke-width="10"/>'
        for y in range(-50,H+100,260):
            b+=f'<path d="M-20 {y} L{W+20} {y+120}" stroke="{DGREEN}" stroke-width="10"/>'
        b+=f'<path d="M-20 520 C 500 470, 900 640, {W+20} 560" stroke="{WATER}" stroke-width="34" fill="none"/>'
        b+=f'<path d="M-20 520 C 500 470, 900 640, {W+20} 560" stroke="{INK}" stroke-width="4" fill="none" stroke-dasharray="40 30" stroke-dashoffset="{v*18}"/>'
        b+=f'<circle cx="{980+v*6}" cy="380" r="16" fill="{OCHRE}"/><path d="M{980+v*6} 396 l0 40"/>'
        return wrap(b,seed)
    if name=="panels":
        b=f'<rect x="0" y="0" width="{W}" height="430" fill="{SKY}" stroke="none"/><rect x="0" y="430" width="{W}" height="650" fill="{GREEN}" stroke="none"/>'
        b+=f'<circle cx="1650" cy="150" r="70" fill="{OCHRE}"/>'
        for k in range(8):
            a=k*math.pi/4+v*0.12; b+=f'<line x1="{1650+95*math.cos(a)}" y1="{150+95*math.sin(a)}" x2="{1650+135*math.cos(a)}" y2="{150+135*math.sin(a)}" stroke="{OCHRE}"/>'
        b+=panels(150,330,6,200,110,24)
        b+=f'<rect x="1420" y="560" width="190" height="210" fill="#C9C3B5"/><text x="1515" y="680" font-size="44" text-anchor="middle" fill="{INK}" stroke="none" font-family="sans-serif">PUMP</text>'
        b+=f'<path d="M1300 520 C 1350 560, 1380 600, 1420 640" fill="none"/>'
        b+=f'<path d="M1610 720 L1900 720" stroke-width="22" stroke="#8A8A8A"/>'
        for i in range(7): b+=f'<path d="M{60+i*270} 1000 l30 -70 l30 70" fill="none" stroke="{DGREEN}"/>'
        return wrap(b,seed)
    if name=="channel":
        b=f'<rect width="{W}" height="{H}" fill="#C8B48A" stroke="none"/><path d="M0 560 L{W} 470 L{W} 760 L0 880 Z" fill="{WATER}"/>'
        b+=f'<rect x="180" y="250" width="260" height="380" fill="#B8B2A4"/><rect x="420" y="380" width="200" height="70" fill="#8A8A8A"/>'
        for i in range(6):
            o=(v*22+i*40)%220
            b+=f'<path d="M620 {400+i*8} Q {700+o*0.3} {430+i*10}, {660+o} {600+i*30}" fill="none" stroke="#E8F3F7" stroke-width="7"/>'
        for i in range(8):
            o=(v*30+i*170)%1700
            b+=f'<path d="M{200+o} {700-o*0.06} q30 -14 60 0" fill="none" stroke="#E8F3F7" stroke-width="6"/>'
        b+=f'<path d="M1400 320 l60 -120 l60 120" fill="{DGREEN}"/><path d="M1600 340 l50 -100 l50 100" fill="{DGREEN}"/>'
        return wrap(b,seed)
    if name=="hands":
        b=f'<rect width="{W}" height="{H}" fill="#CFC6B3" stroke="none"/>'
        b+=f'<ellipse cx="960" cy="640" rx="430" ry="260" fill="#7A7F86"/><ellipse cx="960" cy="610" rx="300" ry="160" fill="#9AA0A8"/>'
        for k in range(10):
            a=k*math.pi/5; b+=f'<line x1="{960+150*math.cos(a)}" y1="{610+80*math.sin(a)}" x2="{960+280*math.cos(a)}" y2="{610+150*math.sin(a)}" stroke-width="4"/>'
        dx=[0,14,0,-10][v%4]
        b+=f'<path d="M{380+dx} 1080 L{560+dx} 620 Q{600+dx} 560 {660+dx} 600 L{700+dx} 700 L{560+dx} 1080 Z" fill="{SKIN}"/>'
        b+=f'<line x1="{660+dx}" y1="600" x2="{860+dx}" y2="560" stroke-width="16"/><rect x="{560+dx}" y="560" width="110" height="40" fill="{OCHRE}" transform="rotate(-10 {600+dx} 580)"/>'
        b+=f'<path d="M1540 1080 L1380 700 Q1340 640 1290 680 L1250 760 L1380 1080 Z" fill="{SKIN}"/>'
        b+=f'<rect x="1430" y="140" width="330" height="200" fill="#2E3A3F"/><text x="1595" y="262" font-size="70" text-anchor="middle" fill="#9FE3B0" stroke="none" font-family="monospace">{["2.4kW","2.3kW","2.4kW","2.5kW"][v%4]}</text>'
        return wrap(b,seed)
    if name=="harvest":
        b=f'<rect x="0" y="0" width="{W}" height="560" fill="#E9D9B0" stroke="none"/><rect x="0" y="560" width="{W}" height="520" fill="#C9B45E" stroke="none"/>'
        b+=f'<circle cx="300" cy="200" r="80" fill="{OCHRE}"/>'
        for i in range(22): b+=f'<path d="M{i*90} 1080 l20 -{140+(i*37)%60}" stroke="#8C7A30"/>'
        x=900+v*10; step=[0,30,0,-30][v%4]
        b+=f'<ellipse cx="{x}" cy="300" rx="170" ry="70" fill="#B69A40"/>'
        for i in range(9): b+=f'<line x1="{x-150+i*38}" y1="250" x2="{x-170+i*40}" y2="360" stroke-width="4"/>'
        b+=f'<circle cx="{x}" cy="410" r="48" fill="{SKIN}"/><path d="M{x-40} 372 L{x-40} 330 M{x+40} 372 L{x+40} 330"/>'
        b+=f'<path d="M{x-80} 470 L{x+80} 470 L{x+60} 720 L{x-60} 720 Z" fill="#E4E0D6"/>'
        b+=f'<path d="M{x-40} 720 L{x-50-step} 900 M{x+40} 720 L{x+50+step} 900" stroke-width="22"/>'
        return wrap(b,seed)
    if name=="road":
        b=f'<rect x="0" y="0" width="{W}" height="520" fill="{SKY}" stroke="none"/><rect x="0" y="520" width="{W}" height="560" fill="{GREEN}" stroke="none"/>'
        b+=f'<path d="M760 520 L1160 520 L1700 1080 L220 1080 Z" fill="#9C978C"/>'
        b+=f'<path d="M960 540 L960 1080" stroke="{PAPER}" stroke-width="10" stroke-dasharray="60 60" stroke-dashoffset="{-v*30}"/>'
        for i,(tx,ty,s) in enumerate([(200,520,1.4),(520,500,0.9),(1420,500,0.9),(1700,520,1.4)]):
            b+=f'<line x1="{tx}" y1="{ty}" x2="{tx}" y2="{ty-170*s}" stroke-width="12"/><ellipse cx="{tx}" cy="{ty-200*s}" rx="{110*s}" ry="{80*s}" fill="{DGREEN}"/>'
        y=640+[0,4,0,-4][v%4]
        b+=f'<circle cx="840" cy="{y+260}" r="70" fill="none" stroke-width="14"/><circle cx="1100" cy="{y+260}" r="70" fill="none" stroke-width="14"/>'
        b+=f'<path d="M840 {y+260} L940 {y+150} L1060 {y+150} L1100 {y+260}" fill="none" stroke-width="12"/><rect x="900" y="{y+120}" width="140" height="40" fill="#C0392B"/>'
        b+=f'<path d="M960 {y+130} L940 {y-10} L1010 {y-10} L1020 {y+130} Z" fill="{SHIRT}"/><circle cx="975" cy="{y-60}" r="45" fill="{SKIN}"/><path d="M930 {y-75} Q975 {y-140} 1020 {y-75} Z" fill="{OCHRE}"/>'
        return wrap(b,seed)

os.makedirs(f"{WORK}/svg", exist_ok=True)
NV={"interview":12,"paddy":12,"panels":12,"channel":12,"hands":12,"harvest":12,"road":12}
for name,n in NV.items():
    for v in range(n):
        open(f"{WORK}/svg/{name}_{v:02d}.svg","w").write(scene(name, 1+v%3, v))
print("ok")
