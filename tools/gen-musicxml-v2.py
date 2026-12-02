# One-off generator for public/present-b1-2-v2.musicxml (transcription v2). v1 file is left untouched.
def n(step,octv,dur,typ,voice,staff,alter=None,chord=False,grace=False,beam=None,slurs=()):
    s="      <note>\n"
    if grace: s+="        <grace/>\n"
    if chord: s+="        <chord/>\n"
    s+="        <pitch><step>%s</step>%s<octave>%d</octave></pitch>\n"%(step,"<alter>%d</alter>"%alter if alter else "",octv)
    if not grace: s+="        <duration>%d</duration>\n"%dur
    s+="        <voice>%d</voice>\n        <type>%s</type>\n        <staff>%d</staff>\n"%(voice,typ,staff)
    if beam: s+="        <beam number=\"1\">%s</beam>\n"%beam
    if slurs: s+="        <notations>"+"".join('<slur type="%s" number="%d"/>'%(t,k) for t,k in slurs)+"</notations>\n"
    return s+"      </note>\n"
def rest(dur,typ,voice,staff,measure=False,comment=None):
    c="      <!-- %s -->\n"%comment if comment else ""
    r='<rest measure="yes"/>' if measure else "<rest/>"
    return c+"      <note>\n        %s\n        <duration>%d</duration>\n        <voice>%d</voice>\n        <type>%s</type>\n        <staff>%d</staff>\n      </note>\n"%(r,dur,voice,typ,staff)
def bk(d): return "      <backup><duration>%d</duration></backup>\n"%d
def bass_measure():
    s=n("F",2,8,"whole",1,2)+bk(8)
    s+=rest(1,"eighth",2,2)+n("A",2,1,"eighth",2,2,slurs=[("start",3)])
    seq=["F","C","F","C","F","C"]; beams=["begin","continue","continue","continue","continue","end"]
    for i,(p,b) in enumerate(zip(seq,beams)):
        s+=n(p,3,1,"eighth",2,2,beam=b,slurs=[("stop",3)] if i==5 else ())
    return s
def treble1():
    return (n("A",3,0,"eighth",1,1,grace=True,slurs=[("start",1)])+n("C",4,0,"eighth",1,1,grace=True)+
      n("A",3,4,"half",1,1,slurs=[("stop",1),("start",2)])+n("C",4,4,"half",1,1,chord=True)+
      n("D",5,2,"quarter",1,1)+n("C",5,1,"eighth",1,1,beam="begin")+n("A",4,1,"eighth",1,1,beam="end")+bk(8)+
      rest(4,"half",2,1,comment="assumed/unverified: half rest in lower voice beats 1-2, rest symbol not verified in scan")+
      n("D",4,4,"half",2,1))
def treble2():
    return (n("D",4,1,"eighth",1,1,beam="begin")+n("F",4,1,"eighth",1,1,beam="end")+
            n("A",4,2,"quarter",1,1)+n("B",4,4,"half",1,1,alter=-1,slurs=[("stop",2)])+bk(8)+
            rest(8,"whole",2,1,measure=True,comment="assumed/unverified: measure rest, lower-voice content of bar 2 not verified in scan"))
FIRST=open("tools/gen-musicxml.py").read().split("FIRST='''")[1].split("'''")[0]
def measure(num,tr,note=""):
    return '    <measure number="%d">\n'%num+(FIRST if num==1 else "")+note+tr+bk(8)+bass_measure()+"    </measure>\n"
x='''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>그가 주신 선물</work-title></work>
  <movement-title>The Present From Him — Piano intro bars 1-2 (transcription v2, scan-checked draft)</movement-title>
  <identification>
    <creator type="composer">지혜정</creator>
    <encoding><software>orchestration-score PoC-01</software></encoding>
  </identification>
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
'''+measure(1,treble1(),"      <!-- Treble phrase slur (number 2): in the original it spans bars 1-3; in this 2-bar excerpt it starts at the A3+C4 chord and stops at bar 2 Bb4 (continues into bar 3, not transcribed) -->\n")+measure(2,treble2())+"  </part>\n</score-partwise>\n"
open("public/present-b1-2-v2.musicxml","w").write(x)
