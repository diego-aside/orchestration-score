# One-off generator for public/present-b1-2.musicxml (confirmed transcription only)
def n(step,octv,dur,typ,voice,staff,alter=None,chord=False,grace=False,beam=None,slur=None):
    s="      <note>\n"
    if grace: s+="        <grace/>\n"
    if chord: s+="        <chord/>\n"
    s+="        <pitch><step>%s</step>%s<octave>%d</octave></pitch>\n"%(step,"<alter>%d</alter>"%alter if alter else "",octv)
    if not grace: s+="        <duration>%d</duration>\n"%dur
    s+="        <voice>%d</voice>\n        <type>%s</type>\n        <staff>%d</staff>\n"%(voice,typ,staff)
    if beam: s+="        <beam number=\"1\">%s</beam>\n"%beam
    if slur: s+="        <notations><slur type=\"%s\" number=\"1\"/></notations>\n"%slur
    return s+"      </note>\n"
def rest(dur,typ,voice,staff):
    return "      <note>\n        <rest/>\n        <duration>%d</duration>\n        <voice>%d</voice>\n        <type>%s</type>\n        <staff>%d</staff>\n      </note>\n"%(dur,voice,typ,staff)
def bk(d): return "      <backup><duration>%d</duration></backup>\n"%d
TV,B1,B2=1,1,2
def treble1():
    return (n("A",3,0,"eighth",TV,1,grace=True,slur="start")+n("C",4,0,"eighth",TV,1,grace=True)+
      n("A",3,4,"half",TV,1,slur="stop")+n("C",4,4,"half",TV,1,chord=True)+n("E",4,4,"half",TV,1,chord=True)+
      n("D",5,2,"quarter",TV,1)+n("C",5,1,"eighth",TV,1,beam="begin")+n("A",4,1,"eighth",TV,1,beam="end"))
def treble2():
    return (n("D",4,1,"eighth",TV,1,beam="begin")+n("F",4,1,"eighth",TV,1,beam="end")+
            n("A",4,2,"quarter",TV,1)+n("B",4,4,"half",TV,1,alter=-1))
def bass():
    s=rest(1,"eighth",B1,2)
    for i in range(7): s+=n("D" if i%2==0 else "F",3,1,"eighth",B1,2)
    return s+bk(8)+n("B",1,8,"whole",B2,2,alter=-1)
FIRST='''      <attributes>
        <divisions>2</divisions>
        <key><fifths>-1</fifths><mode>major</mode></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>
      </attributes>
      <direction placement="above">
        <direction-type><words font-style="italic">Espressivo</words></direction-type>
        <direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>75</per-minute></metronome></direction-type>
        <sound tempo="75"/>
      </direction>
      <direction placement="below">
        <direction-type><dynamics><p/></dynamics></direction-type>
        <staff>1</staff>
      </direction>
'''
def measure(num,tr): return '    <measure number="%d">\n'%num+(FIRST if num==1 else "")+tr+bk(8)+bass()+"    </measure>\n"
x='''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>그가 주신 선물</work-title></work>
  <movement-title>The Present From Him — Piano intro bars 1-2 (transcription DRAFT, unverified)</movement-title>
  <identification>
    <creator type="composer">지혜정</creator>
    <encoding><software>orchestration-score PoC-01</software></encoding>
  </identification>
  <part-list>
    <score-part id="P1"><part-name>Piano</part-name></score-part>
  </part-list>
  <part id="P1">
'''+measure(1,treble1())+measure(2,treble2())+"  </part>\n</score-partwise>\n"
open("public/present-b1-2.musicxml","w").write(x)
