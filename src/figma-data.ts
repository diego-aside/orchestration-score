// 피그마 설정 화면 데이터 (src-04-settings.js에서 추출, 78행)
export interface SettingRow { label: string; options: string; value: string }
export interface SettingGroup { name: string; desc: string; rows: SettingRow[] }
export interface SettingScreen { id: string; title: string; groups: SettingGroup[] }
export const SETTING_SCREENS: SettingScreen[] = [
  {
    "id": "S06 설정 표시와 배치",
    "title": "설정 · 표시와 배치",
    "groups": [
      {
        "name": "표시 (Display)",
        "desc": "가사를 숨겨도 성부는 지워지지 않습니다. 운지 번호를 숨겨도 음표 배치는 그대로입니다.",
        "rows": [
          {
            "label": "음높이 기준 Pitch",
            "options": "Written pitch · Concert pitch",
            "value": "Concert pitch"
          },
          {
            "label": "타브 Tabs",
            "options": "Notes · Notes and tabs · Tabs with rhythms · Tabs",
            "value": "Notes"
          },
          {
            "label": "코드 기호 Chord symbols",
            "options": "Off · Chords",
            "value": "Chords"
          },
          {
            "label": "코드 기호 위치",
            "options": "Above the top staff · Above keyboards, guitars and basses",
            "value": "맨 위 오선 위"
          },
          {
            "label": "가사 Lyrics",
            "options": "On · Off",
            "value": "On"
          },
          {
            "label": "가사 절 번호",
            "options": "Off · Number concurrent verses",
            "value": "Off"
          },
          {
            "label": "운지 번호 Fingerings",
            "options": "Off · Fingering",
            "value": "Fingering"
          },
          {
            "label": "마디 번호 Bar numbers",
            "options": "Off · Show every system · Show a number every bar",
            "value": "단마다"
          },
          {
            "label": "두 번째 엔딩 마디 번호",
            "options": "Continue counting · Same numbers as the first ending",
            "value": "계속 세기"
          },
          {
            "label": "첫 단 악기 이름",
            "options": "Auto · Full · Short · None",
            "value": "Auto"
          },
          {
            "label": "이후 단 악기 이름",
            "options": "Auto · Full · Short · None",
            "value": "Auto"
          }
        ]
      },
      {
        "name": "페이지 배치 (Layout)",
        "desc": "원본 스캔을 자르는 설정이 아니라, 새 악보를 인쇄할 때의 배치입니다. A4 세로 · 여백 14mm · 오선 6.6mm가 기본값입니다.",
        "rows": [
          {
            "label": "오선 크기 Staff size",
            "options": "작게 · 6.6 mm 직접 입력 · 크게 · Set to Auto",
            "value": "6.6 mm"
          },
          {
            "label": "첫 단 들여쓰기",
            "options": "작게 · Auto 직접 입력 · 크게",
            "value": "Auto"
          },
          {
            "label": "단 사이 간격",
            "options": "10 staff spaces · 최소 4 staff spaces",
            "value": "10"
          },
          {
            "label": "오선 사이 간격",
            "options": "6 staff spaces · 큰보표 6 · 최소 1",
            "value": "6"
          },
          {
            "label": "마지막 단 양쪽 맞춤",
            "options": "On · Off",
            "value": "On"
          },
          {
            "label": "여러 마디 쉼표",
            "options": "Separate · Grouped · Bar range under each rest",
            "value": "Separate"
          },
          {
            "label": "빈 오선 숨기기",
            "options": "Show all · Hide empty · Keep every staff on the first system",
            "value": "Hide empty"
          },
          {
            "label": "여러 오선 악기 숨기기",
            "options": "Hide together · Hide each staff",
            "value": "함께 숨기기"
          },
          {
            "label": "빈 마디 Empty bars",
            "options": "Keep · Cut away",
            "value": "Keep"
          },
          {
            "label": "오시아 Ossias",
            "options": "Show · Hide",
            "value": "Show"
          }
        ]
      }
    ]
  },
  {
    "id": "S07 설정 문자와 글꼴",
    "title": "설정 · 문자와 글꼴",
    "groups": [
      {
        "name": "문자·글꼴 (Text)",
        "desc": "기호용·일반 텍스트용·가사용 글꼴을 나눕니다. 음악 글꼴은 Bravura · Leipzig · Leland · Maestro와 손글씨 계열 중에서 고릅니다.",
        "rows": [
          {
            "label": "음악 글꼴 Music font",
            "options": "Sebastian · Bravura · Leipzig · Leland · Maestro",
            "value": "Sebastian"
          },
          {
            "label": "텍스트 글꼴 Text font",
            "options": "Instrument Sans",
            "value": "Instrument Sans"
          },
          {
            "label": "가사 글꼴 Lyrics font",
            "options": "Instrument Sans Condensed",
            "value": "Condensed"
          },
          {
            "label": "제목 표시 Show title",
            "options": "켜기 · 끄기",
            "value": "켜짐"
          },
          {
            "label": "쪽 번호 표시",
            "options": "켜기 · 끄기",
            "value": "켜짐"
          },
          {
            "label": "머리글 제목 표시",
            "options": "켜기 · 끄기",
            "value": "꺼짐"
          },
          {
            "label": "템포 Tempo",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "점진적 템포 변화",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "표현 지시 Expression",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄 · 오선에서 거리 1 · Auto",
            "value": "거리 1"
          },
          {
            "label": "연주 기법 Playing technique",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄 · 오선에서 거리 0.5 · Auto",
            "value": "거리 0.5"
          },
          {
            "label": "오선 지시 Staff instruction",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄 · 오선에서 거리 1 · Auto",
            "value": "거리 1"
          },
          {
            "label": "단 지시 System instruction",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄 · 오선에서 거리 Auto",
            "value": "Auto"
          },
          {
            "label": "도약 지시 Jumps",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄 · 오선에서 거리 Auto",
            "value": "Auto"
          },
          {
            "label": "메트로놈 표기",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "코드 기호 글자",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "로마 숫자 Roman numerals",
            "options": "작게 · 크게",
            "value": "기본"
          },
          {
            "label": "숫자 베이스 Figured bass",
            "options": "작게 · 크게",
            "value": "기본"
          },
          {
            "label": "가사 글자 Lyrics",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "마디 번호 글자",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "리허설 마크",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄 · Box · Circle · None",
            "value": "Box"
          },
          {
            "label": "운지 번호 글자",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "제목 Title",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "헌정 Dedication",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "부제 Subtitle",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "작곡가 Composer",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "편곡자 Arranger",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "작사자 Lyricist",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "저작권 Copyright",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "쪽 번호 글자",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "악기 이름 글자",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "프렛 번호 Fret numbers",
            "options": "작게 · 크게 · 굵게 · 기울임 · 밑줄",
            "value": "기본"
          },
          {
            "label": "오선에서 기본 거리",
            "options": "작게 · 3 staff spaces 직접 입력 · 크게",
            "value": "3"
          }
        ]
      }
    ]
  },
  {
    "id": "S08 설정 조판 재생 롤 편집",
    "title": "설정 · 조판 · 재생 · 롤 · 편집",
    "groups": [
      {
        "name": "악보 조판 (Engraving)",
        "desc": "같은 소리를 다른 표기법으로 그리는 설정입니다. 해당 기호가 없는 악보에서는 바꿔도 눈에 띄는 차이가 없을 수 있습니다.",
        "rows": [
          {
            "label": "점 있는 음과 없는 음 머리 공유",
            "options": "On · Off",
            "value": "Off"
          },
          {
            "label": "검은 음과 2분음표 머리 공유",
            "options": "On · Off",
            "value": "Off"
          },
          {
            "label": "주의 임시표",
            "options": "Off · Show · Show parenthesized",
            "value": "Show"
          },
          {
            "label": "이음표에서 슬러",
            "options": "Follow the tie · End where written",
            "value": "이음표 따르기"
          },
          {
            "label": "쉼표 위 빔",
            "options": "Off · Auto · On",
            "value": "Auto"
          },
          {
            "label": "빔 묶기 Beam grouping",
            "options": "Use profile · 박자별 · 8분음표 · 16분음표 · Join the bar · Separate the beats · Custom",
            "value": "프로필 사용"
          },
          {
            "label": "보조 빔 나누기",
            "options": "On · Off",
            "value": "On"
          },
          {
            "label": "페달 시작 모양",
            "options": "Ped. · Ped · P · Hook only",
            "value": "Ped."
          },
          {
            "label": "페달 이어짐 모양",
            "options": "Line · Sign at end · None",
            "value": "Line"
          }
        ]
      },
      {
        "name": "재생·반주 (Playback)",
        "desc": "코드 기호를 표시하는 것과, 코드 기호로 반주를 연주하는 것은 별개입니다.",
        "rows": [
          {
            "label": "반주 Accompaniment",
            "options": "Auto · On · Off",
            "value": "Auto"
          },
          {
            "label": "반주 스타일 Style",
            "options": "Piano · Guitar · Bass · Drums · Held/Pulsed/Broken chords · Alberti · Swing · Bossa nova · Walking bass · Stride · Jazz ballad 등",
            "value": "Piano"
          },
          {
            "label": "빗금 없는 꾸밈음 위치",
            "options": "Before the beat · On the beat",
            "value": "박 앞"
          }
        ]
      },
      {
        "name": "피아노롤 (Piano roll)",
        "desc": "낙하 속도와 곡 재생 배속은 별도 조작입니다.",
        "rows": [
          {
            "label": "음이름 Note names",
            "options": "Never · While playing · Always",
            "value": "Never"
          },
          {
            "label": "손가락 번호",
            "options": "Off · On",
            "value": "On"
          },
          {
            "label": "코드 기호 표시",
            "options": "Off · On",
            "value": "Off"
          },
          {
            "label": "손 색 Hand colors",
            "options": "One color · By hand · 색상 선택 · Default",
            "value": "손별"
          },
          {
            "label": "트랙 색 Track colors",
            "options": "색상 선택 · Default",
            "value": "Default"
          },
          {
            "label": "음 블록 줄이기",
            "options": "작게 · 크게",
            "value": "기본"
          },
          {
            "label": "낙하 속도 Fall speed",
            "options": "작게 · 크게",
            "value": "기본"
          },
          {
            "label": "박 가이드선 Beat lines",
            "options": "Off · On",
            "value": "Off"
          },
          {
            "label": "안내선 Guiding lines",
            "options": "Off · On",
            "value": "Off"
          },
          {
            "label": "시각 효과 Visualization",
            "options": "Plain · Glow · Glow and sparks",
            "value": "Plain"
          }
        ]
      },
      {
        "name": "편집 환경 (Editor)",
        "desc": "브라우저에 저장되어 다른 악보에도 적용됩니다.",
        "rows": [
          {
            "label": "팔레트 미리보기",
            "options": "가리키면 미리 보여 줍니다",
            "value": "켜짐"
          },
          {
            "label": "최근 동작 기록",
            "options": "Reset recent actions",
            "value": "기록 유지"
          },
          {
            "label": "패널 배치",
            "options": "Reset panel layout",
            "value": "현재 배치"
          }
        ]
      }
    ]
  }
];
