/* ==========================================================================
   가게말 — 셀프 문구 스튜디오 app.js
   1) 내장 스마트 규칙 엔진 (서버·로그인 없이 브라우저에서 바로 동작)
   2) AI 문구 모드 (/api/generate, config.js의 aiEnabled=true일 때만 호출, 실패 시 자동 폴백)
   3) 무료 체험 카운터(localStorage) · Pro 모달 · 원클릭 복사
   ========================================================================== */
(function () {
  'use strict';

  /* ============================================================
     0. 설정
     ============================================================ */
  var DEFAULTS = {
    brandName: '가게말',
    contactEmail: 'koreansumilim@gmail.com',
    freeLimit: 3,
    pro: { name: '가게말 Pro', price: 19900, priceLabel: '월 19,900원', period: '월' },
    refundDays: 14,
    polarCheckoutUrl: '',
    paymentLinkUrl: '',
    proUnlockCode: '',
    aiEnabled: false,
    aiEndpoint: '/api/generate',
    aiTimeoutMs: 20000
  };

  function mergeConfig(base, extra) {
    var out = {};
    var k;
    for (k in base) { if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k]; }
    if (extra && typeof extra === 'object') {
      for (k in extra) {
        if (!Object.prototype.hasOwnProperty.call(extra, k)) continue;
        if (extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) && out[k] && typeof out[k] === 'object') {
          out[k] = mergeConfig(out[k], extra[k]);
        } else if (extra[k] !== undefined) {
          out[k] = extra[k];
        }
      }
    }
    return out;
  }

  var CFG = mergeConfig(DEFAULTS, window.GAGEMAL_CONFIG || {});

  var STORAGE = {
    usage: 'gagemal_usage_v1',
    prefs: 'gagemal_prefs_v1',
    pro: 'gagemal_pro_v1'
  };

  /* ============================================================
     1. 도메인 상수
     ============================================================ */
  var INDUSTRIES = {
    cafe: {
      name: '카페', role: '사장', emoji: '☕', noun: '메뉴',
      newmenuFriendly: '새 시즌 메뉴가 찾아왔어요 ☕',
      newmenuPlain: '새 시즌 메뉴를 안내드립니다.',
      dailyTitle: '오늘의 카페 이야기',
      orderObj: '주문해 주신 음료'
    },
    restaurant: {
      name: '음식점', role: '사장', emoji: '🍽️', noun: '메뉴',
      newmenuFriendly: '새 메뉴가 찾아왔어요 🍽️',
      newmenuPlain: '새 메뉴를 안내드립니다.',
      dailyTitle: '오늘의 주방 이야기',
      orderObj: '애써 주문해 주신 한 끼'
    },
    salon: {
      name: '미용실', role: '원장', emoji: '✂️', noun: '스타일',
      newmenuFriendly: '새 스타일을 준비했어요 ✂️',
      newmenuPlain: '새 스타일을 안내드립니다.',
      dailyTitle: '오늘의 미용실 이야기',
      orderObj: '예약하신 시술'
    },
    nail_pilates: {
      name: '네일·필라테스', role: '원장', emoji: '✨', noun: '시술·수업',
      newmenuFriendly: '새 시술·프로그램을 준비했어요 ✨',
      newmenuPlain: '새 시술·수업을 안내드립니다.',
      dailyTitle: '오늘의 스튜디오 이야기',
      orderObj: '예약하신 시술'
    },
    other: {
      name: '기타 매장', role: '대표', emoji: '🌿', noun: '소식',
      newmenuFriendly: '새로운 소식을 준비했어요 🌿',
      newmenuPlain: '새 소식을 안내드립니다.',
      dailyTitle: '오늘의 매장 이야기',
      orderObj: '주문하신 상품'
    }
  };

  var TONES = {
    friendly: {
      name: '친근한 정중체',
      hint: '예: “~에요” 어미에 이모지 한두 개. 따뜻하고 편안한 느낌이에요.'
    },
    plain: {
      name: '담백한 정중체',
      hint: '예: “~습니다” 담백한 문장. 이모지 없이 차분하게 씁니다.'
    },
    formal: {
      name: '격식체',
      hint: '예: “~드립니다”, “~바랍니다”. 격식 있고 단정한 표현, 이모지 없음.'
    }
  };

  var TOPICS = {
    newmenu: { name: '신메뉴' },
    hours: { name: '휴무·영업시간' },
    event: { name: '이벤트' },
    daily: { name: '일상' }
  };

  var CHANNELS = {
    instagram: { name: '인스타그램' },
    threads: { name: '스레드' },
    notice: { name: '매장 공지' }
  };

  var VERSION_META = [
    { id: 'warm', badge: 'A', title: '따뜻한 공감형', subPos: '공감과 감사 중심', subLow: '진심 어린 사과와 공감' },
    { id: 'clean', badge: 'B', title: '깔끔한 기본형', subPos: '짧고 담백하게', subLow: '짧고 차분하게' },
    { id: 'defense', badge: 'C', title: '재방문 유도·컴플레인 방어형', subPos: '단골 재방문을 부르는 마무리', subLow: '사과 → 원인 → 조치로 차분하게' }
  ];

  /* ============================================================
     2. 한글 조사 · 정리 유틸
     ============================================================ */
  function norm(v) {
    return (typeof v === 'string' ? v : '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  function oneLine(v) {
    return norm(v).replace(/\s+/g, ' ');
  }

  function cut(v, n) {
    var s = String(v == null ? '' : v);
    return s.length > n ? s.slice(0, n) : s;
  }

  function hasBatchim(word) {
    var w = String(word == null ? '' : word).replace(/[\s"'’”)\]}]+$/g, '');
    if (!w) return false;
    var code = w.charCodeAt(w.length - 1);
    if (code < 0xAC00 || code > 0xD7A3) return false;
    return (code - 0xAC00) % 28 !== 0;
  }

  function isRieulBatchim(word) {
    var w = String(word == null ? '' : word).trim();
    if (!w) return false;
    var code = w.charCodeAt(w.length - 1);
    if (code < 0xAC00 || code > 0xD7A3) return false;
    return (code - 0xAC00) % 28 === 8;
  }

  /* pair 예: '이/가', '을/를', '은/는', '으로/로' — 앞이 받침 있을 때, 뒤가 없을 때 */
  function particle(word, pair) {
    var p = pair.split('/');
    if (pair === '으로/로') {
      if (hasBatchim(word)) return isRieulBatchim(word) ? p[1] : p[0];
      return p[1];
    }
    return hasBatchim(word) ? p[0] : p[1];
  }

  function josa(word, pair) {
    return String(word) + particle(word, pair);
  }

  function q(word) {
    return '\u2018' + word + '\u2019';
  }

  function qj(word, pair) {
    return q(word) + particle(word, pair);
  }

  function joinSentences(parts) {
    return parts.filter(Boolean).join(' ').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
  }

  /* ============================================================
     3. 리뷰 디테일 추출 (사전 + 토큰 폴백)
     ============================================================ */
  var DETAIL_TIER1 = [
    /* 카페 */
    '고구마 라떼', '딸기 라떼', '카페 라떼', '바닐라 라떼', '말차 라떼', '녹차 라떼', '초코 라떼',
    '아메리카노', '카페라떼', '바닐라라떼', '딸기라떼', '고구마라떼', '말차라떼', '녹차라떼', '초코라떼',
    '카푸치노', '플랫화이트', '콜드브루', '아인슈페너', '밀크티', '스무디', '에이드', '치즈케이크', '케이크',
    '브라우니', '스콘', '크루아상', '쿠키', '마카롱', '베이글', '샌드위치', '크로플', '베이커리', '브런치',
    '디저트', '커피', '라떼',
    /* 음식점 */
    '제육볶음', '김치찌개', '된장찌개', '순두부찌개', '파스타', '피자', '치킨', '떡볶이', '튀김', '초밥',
    '삼겹살', '불고기', '국밥', '냉면', '라면', '돈까스', '카레', '덮밥', '반찬', '국물', '면발', '토핑', '소스',
    /* 미용실·뷰티 */
    '레이어드 컷', '레이어드', '단발', '펌', '염색', '탈색', '클리닉', '두피', '헤어', '머릿결', '머리결',
    '네일', '젤네일', '속눈썹', '왁싱', '피부관리', '시술',
    /* 필라테스·요가 */
    '필라테스', '요가', '수업', '스트레칭', '자세', '운동', '소수정예'
  ];

  var DETAIL_TIER2 = ['창가 자리', '창가', '테라스', '루프탑', '인테리어', '분위기', '음악', '플레이리스트', '좌석', '자리', '주차'];
  var DETAIL_TIER3 = ['친절', '응대', '설명', '안내', '예약', '포장', '배달', '가성비', '가격'];

  var DETAIL_PHRASE = { '친절': '친절한 응대' };

  var DETAIL_INDEX = (function () {
    var list = [];
    function add(arr, tier) {
      arr.forEach(function (term) { list.push({ term: term, tier: tier }); });
    }
    add(DETAIL_TIER1, 1);
    add(DETAIL_TIER2, 2);
    add(DETAIL_TIER3, 3);
    return list;
  })();

  function matchLexicon(text, maxCount) {
    var found = [];
    DETAIL_INDEX.forEach(function (entry) {
      var idx = text.indexOf(entry.term);
      if (idx >= 0) {
        found.push({ term: entry.term, phrase: DETAIL_PHRASE[entry.term] || entry.term, idx: idx, len: entry.term.length, tier: entry.tier });
      }
    });
    /* 우선순위: tier 낮을수록(구체적) → 길이 긴 것 → 앞에 나온 것 */
    found.sort(function (a, b) {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (b.len !== a.len) return b.len - a.len;
      return a.idx - b.idx;
    });
    var picked = [];
    found.forEach(function (item) {
      if (picked.length >= maxCount) return;
      var start = item.idx;
      var end = item.idx + item.len;
      var overlaps = picked.some(function (p) { return start < p.idx + p.len && end > p.idx; });
      if (!overlaps) picked.push(item);
    });
    picked.sort(function (a, b) { return a.idx - b.idx; });
    return picked.map(function (p) { return { phrase: p.phrase, term: p.term }; });
  }

  var STOP_WORDS = {
    '진짜': 1, '너무': 1, '정말': 1, '완전': 1, '엄청': 1, '되게': 1, '많이': 1, '조금': 1, '살짝': 1, '좀': 1,
    '그냥': 1, '그리고': 1, '근데': 1, '그런데': 1, '하지만': 1, '여기': 1, '거기': 1, '저기': 1, '이거': 1,
    '그거': 1, '저거': 1, '이곳': 1, '그곳': 1, '오늘': 1, '어제': 1, '내일': 1, '이번': 1, '주말': 1, '평일': 1,
    '시간': 1, '때문': 1, '생각': 1, '정도': 1, '느낌': 1, '기분': 1, '사람': 1, '손님': 1, '매장': 1, '가게': 1,
    '사장님': 1, '원장님': 1, '선생님': 1, '우리': 1, '저희': 1, '거의': 1, '계속': 1, '다시': 1, '이제': 1,
    '같은': 1, '다른': 1, '이런': 1, '그런': 1, '저런': 1, '어떤': 1, '모든': 1, '매우': 1, '특히': 1,
    '방문': 1, '이용': 1, '후기': 1, '리뷰': 1, '별점': 1, '정도': 1, '부분': 1, '때': 1, '거': 1, '것': 1,
    '분': 1, '명': 1, '번': 1, '개': 1, '잔': 1, '그램': 1, '원': 1, '만원': 1
  };

  var TOKEN_ENDING_RE = /(요|다|까|죠|네|군|는데|는데요|어요|아요|해요|예요|에요|이에요|습니다|입니다|했다|합니다|이었다|였다|있다|없다|같다|하다|된다|이다|서|고|며|면|지|게|어|아|해)$/;

  function stripParticleToken(tok) {
    var prev = '';
    var t = tok;
    var guard = 0;
    while (guard < 2) {
      guard += 1;
      prev = t;
      t = t.replace(/(에서는|으로는|으로|에서|부터|까지|한테|보다|처럼|하고|이고|이랑|랑|이|가|은|는|을|를|에|의|도|만|와|과)$/, '');
      if (t === prev || t.length < 2) break;
    }
    return t;
  }

  function extractTokens(text) {
    var cleaned = text
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu, ' ')
      .replace(/[^\uAC00-\uD7A3\u3131-\u318Ea-zA-Z0-9\s]/g, ' ');
    var raw = cleaned.split(/\s+/).filter(Boolean);
    var out = [];
    raw.forEach(function (tok) {
      var t = stripParticleToken(tok);
      if (t.length < 2 || t.length > 10) return;
      if (STOP_WORDS[t] || STOP_WORDS[tok]) return;
      if (!/[\uAC00-\uD7A3]/.test(t)) return;
      if (TOKEN_ENDING_RE.test(t)) return;
      if (out.indexOf(t) === -1) out.push(t);
    });
    return out;
  }

  function stripEmoji(text) {
    return text
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\uFE0F\u200D]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractDetails(reviewText) {
    var text = stripEmoji(reviewText);
    var hits = matchLexicon(text, 2);
    var details = hits.map(function (h) { return h.phrase; });
    if (!details.length) {
      var tokens = extractTokens(text);
      if (tokens.length) details = [tokens[0]];
      if (tokens.length > 1 && tokens[1].length >= 2) details.push(tokens[1]);
    }
    return details;
  }

  function extractShortQuote(reviewText) {
    var s = stripEmoji(reviewText).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var first = s.split(/[.!?\n]/)[0].trim();
    if (first.length < 2) first = s;
    if (first.length > 26) return '';
    return first.replace(/[\s,]+$/g, '');
  }

  /* ============================================================
     4. 리뷰 답글 엔진
     ============================================================ */
  var COMPLAINT_TYPES = {
    delivery: {
      name: '배달·포장',
      context: function (c) { return josa(c.orderObj, '을/를') + ' 제대로 드리지 못해 마음이 무겁습니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 포장할 때 밀봉과 출고 확인을 더 꼼꼼히 챙겼어야 했는데 그 부분이 부족했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 포장할 때 밀봉과 출고 확인을 더 꼼꼼히 챙겼어야 했는데 그 부분이 부족했습니다.',
      actionF: '앞으로는 포장 이중 확인과 출고 전 점검을 철저히 하겠어요',
      actionP: '앞으로는 포장 이중 확인과 출고 전 점검을 철저히 하겠습니다',
      tip: '환불·쿠폰 같은 보상은 자동으로 약속하지 않았어요. 매장 원칙이 있으면 “확인 후 안내드리겠습니다” 뒤에 한 줄로 덧붙여 주세요.'
    },
    taste: {
      name: '맛·양·온도',
      context: function () { return '기대하고 드셨을 텐데 입맛에 맞지 않아 속상하셨겠습니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 간과 익힘 정도, 온도를 더 꼼꼼히 챙겼어야 했는데 부족했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 간과 익힘 정도, 온도를 더 꼼꼼히 챙겼어야 했는데 부족했습니다.',
      actionF: '주문하실 때 조리와 간을 한 번 더 확인하고, 맛 조절 요청도 꼭 챙기겠어요',
      actionP: '주문하실 때 조리와 간을 한 번 더 확인하고, 맛 조절 요청도 꼭 챙기겠습니다'
    },
    hygiene: {
      name: '이물·위생',
      context: function () { return '믿고 찾아주셨을 텐데 불편하고 놀라셨겠습니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 위생 점검을 더 철저히 하지 못했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 위생 점검을 더 철저히 하지 못했습니다.',
      actionF: '조리 전 재료와 시설 점검을 이중으로 하겠어요',
      actionP: '조리 전 재료와 시설 점검을 이중으로 하겠습니다',
      tip: '이물·건강 관련 언급은 답글과 별도로 손님께 직접 연락하시길 권해요. 플랫폼 신고·환불 절차는 매장 상황에 맞게 확인해 주세요.'
    },
    service: {
      name: '대기·응대',
      context: function () { return '기다리시고 불편하셨을 텐데 마음이 쓰입니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 바쁜 시간대에도 손님 한 분 한 분을 더 살폈어야 했는데 부족했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 바쁜 시간대에도 손님 한 분 한 분을 더 살폈어야 했는데 부족했습니다.',
      actionF: '대기 안내와 응대 순서를 다시 점검하겠어요',
      actionP: '대기 안내와 응대 순서를 다시 점검하겠습니다'
    },
    booking: {
      name: '예약·진행',
      context: function () { return '예약하고 찾아주신 시간이 헛되지 않았어야 했는데 송구합니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 예약 확인과 진행 과정을 더 꼼꼼히 챙기지 못했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 예약 확인과 진행 과정을 더 꼼꼼히 챙기지 못했습니다.',
      actionF: '예약 전날 확인 연락과 진행 전 상담 확인을 철저히 하겠어요',
      actionP: '예약 전날 확인 연락과 진행 전 상담 확인을 철저히 하겠습니다'
    },
    quality: {
      name: '시술·제품 품질',
      context: function () { return '기대에 못 미쳐 아쉬우셨겠습니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 마무리 확인까지 더 꼼꼼히 챙기지 못했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 마무리 확인까지 더 꼼꼼히 챙기지 못했습니다.',
      actionF: '진행 후 상태를 다시 확인하고, 부족한 부분은 상담을 통해 안내드리겠어요',
      actionP: '진행 후 상태를 다시 확인하고, 부족한 부분은 상담을 통해 안내드리겠습니다'
    },
    price: {
      name: '가격·가성비',
      context: function () { return '쓴 만큼 만족스럽지 못하셨다니 마음이 무겁습니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 그만큼 만족스러운 경험을 드리지 못했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 그만큼 만족스러운 경험을 드리지 못했습니다.',
      actionF: '구성과 양, 서비스를 다시 점검하겠어요',
      actionP: '구성과 양, 서비스를 다시 점검하겠습니다'
    },
    general: {
      name: '일반 불편',
      context: function () { return '불편을 드려 마음이 무겁습니다.'; },
      causeF: '말씀해 주신 내용을 살펴보니, 그 부분을 더 세심하게 챙겼어야 했는데 부족했어요.',
      causeP: '말씀해 주신 내용을 살펴보니, 그 부분을 더 세심하게 챙겼어야 했는데 부족했습니다.',
      actionF: '같은 일이 반복되지 않도록 매장 운영을 다시 점검하겠어요',
      actionP: '같은 일이 반복되지 않도록 매장 운영을 다시 점검하겠습니다'
    }
  };

  var COMPLAINT_KEYWORDS = [
    { type: 'delivery', words: [['배달', 2], ['포장', 2], ['쏟', 3], ['흘', 2], ['새어', 2], ['뚜껑', 1], ['불었', 3], ['불어서', 3], ['식었', 2], ['누락', 3], ['빠졌', 1], ['지연', 2], ['기사', 1], ['출고', 1], ['늦게', 1]] },
    { type: 'hygiene', words: [['머리카락', 3], ['이물', 3], ['벌레', 3], ['위생', 3], ['상했', 3], ['냄새', 1], ['곰팡이', 3], ['더럽', 3], ['깨끗하지', 2]] },
    { type: 'taste', words: [['맛없', 3], ['맛 없', 3], ['싱겁', 2], ['너무 짜', 2], ['짜다', 1], ['심심', 1], ['비리', 2], ['덜 익', 2], ['탄 ', 1], ['과하게', 1], ['온도', 1], ['차갑', 2], ['미지근', 2], ['간이', 1]] },
    { type: 'service', words: [['불친절', 3], ['무시', 2], ['말투', 1], ['기다', 2], ['대기', 1], ['오래 걸', 2], ['오래걸', 2], ['응대', 2], ['태도', 1], ['짜증', 2], ['불쾌', 2], ['한참', 1]] },
    { type: 'quality', words: [['별로', 2], ['실망', 2], ['아쉽', 1], ['부족', 1], ['금방', 1], ['벗겨', 3], ['지워', 2], ['유지', 1], ['마음에 안', 2], ['만족스럽지', 2], ['기대에 못', 2], ['엉망', 2]] },
    { type: 'booking', words: [['예약', 2], ['착오', 2], ['노쇼', 2], ['취소', 1]] },
    { type: 'price', words: [['아깝', 2], ['비싸', 2], ['가격', 1], ['가성비', 1]] }
  ];

  function detectComplaintType(text) {
    var best = 'general';
    var bestScore = 0;
    COMPLAINT_KEYWORDS.forEach(function (group) {
      var score = 0;
      group.words.forEach(function (pair) {
        if (text.indexOf(pair[0]) >= 0) score += pair[1];
      });
      if (score > bestScore) {
        bestScore = score;
        best = group.type;
      }
    });
    return best;
  }

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function positivePortion(review) {
    var neg = /(아쉬|기다리|기다렸|늦게|늦어|별로|부족|실망|짜다|짜서|짜요|싱겁|차갑|식었|불편|불친절|비싸|아깝|문제|다만|하지만|근데|그런데|없었|안 좋|그저|좁)/;
    var sentences = review.split(/[.!?\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    return sentences.filter(function (s) { return !neg.test(s); }).join('. ').trim();
  }

  function buildReviewContext(input) {
    var store = cut(oneLine(input.store), 30) || '저희 매장';
    var industryKey = INDUSTRIES[input.industry] ? input.industry : 'cafe';
    var ind = INDUSTRIES[industryKey];
    var toneKey = TONES[input.tone] ? input.tone : 'friendly';
    var review = cut(norm(input.review), 600);
    var rating = parseInt(input.rating, 10);
    if (!(rating >= 1 && rating <= 5)) rating = 5;

    /* 별점 3~4점은 아쉬움 문장을 빼고 좋았던 문장에서만 디테일을 가져온다 */
    var details = [];
    var shortQuote = '';
    if (rating >= 4) {
      var source = rating === 4 ? positivePortion(review) : review;
      details = source ? extractDetails(source) : [];
      shortQuote = (!details.length && source) ? extractShortQuote(source) : '';
    } else if (rating === 3) {
      var pos = positivePortion(review);
      details = pos ? extractDetails(pos) : [];
    }

    return {
      store: store,
      industry: industryKey,
      ind: ind,
      role: ind.role,
      emoji: ind.emoji,
      orderObj: ind.orderObj,
      tone: toneKey,
      rating: rating,
      review: review,
      d1: details[0] || '',
      d2: details[1] || '',
      shortQuote: shortQuote
    };
  }

  function signature(c) {
    return '\u2014 ' + c.store + ' ' + c.role + ' 드림';
  }

  function makeVersions(c, texts) {
    return VERSION_META.map(function (meta, i) {
      return {
        id: meta.id,
        badge: meta.badge,
        title: meta.title,
        sub: (c.rating <= 2 ? meta.subLow : meta.subPos),
        text: texts[i]
      };
    });
  }

  /* ----- 5점 칭찬 ----- */
  function fiveStarVersions(c) {
    var d1 = c.d1, d2 = c.d2, sig = signature(c), tone = c.tone;
    var em = tone === 'friendly' ? c.emoji : '';
    var warm, clean, revisit;

    if (tone === 'friendly') {
      warm = joinSentences([
        d1 ? qj(d1, '이/가') + ' 마음에 드셨다니 정말 다행이에요' + (em ? ' ' + em : '') + '.'
          : (c.shortQuote ? q(c.shortQuote) + ' 한마디 남겨 주셔서 정말 감사해요' + (em ? ' ' + em : '') + '.'
            : '찾아주셔서 정말 감사해요' + (em ? ' ' + em : '') + '.'),
        d2 ? q(d2) + '도 기억해 주셔서 기쁘네요.' : '',
        c.shortQuote ? '그 한마디가 오늘 큰 힘이 됐어요.' : (d1 ? '손님이 남겨 주신 말씀 한마디가 오늘 큰 힘이 됐어요.' : '남겨 주신 별점만으로도 큰 힘이 됐어요.'),
        '다음에 오실 때도 정성껏 준비해 둘게요.',
        '따뜻한 말씀 감사합니다, 또 뵙겠습니다!',
        sig
      ]);

      clean = joinSentences([
        d1 ? q(d1) + ' 칭찬 감사해요.'
          : (c.shortQuote ? q(c.shortQuote) + ' 남겨 주셔서 감사해요.' : '방문해 주셔서 감사해요.'),
        d2 ? q(d2) + '도 좋게 봐 주셔서 기뻤어요.' : '',
        '다음에 오실 때도 정성껏 준비해 둘게요.',
        '또 뵙겠습니다!',
        sig
      ]);

      revisit = joinSentences([
        d1 ? q(d1) + ' 생각나실 때 언제든 편하게 들러 주세요.' : '언제든 편하게 다시 찾아주세요.',
        d2 ? q(d2) + '도 잊지 않고 챙겨 드릴게요.' : '',
        '다음에 오실 때도 기분 좋은 시간 보내실 수 있게 준비해 둘게요.',
        sig
      ]);
    } else if (tone === 'plain') {
      warm = joinSentences([
        d1 ? qj(d1, '이/가') + ' 마음에 드셨다니 다행입니다.'
          : (c.shortQuote ? q(c.shortQuote) + ' 한마디 남겨 주셔서 감사합니다.' : '찾아주셔서 감사합니다.'),
        d2 ? q(d2) + '도 기억해 주셔서 감사합니다.' : '',
        c.shortQuote ? '그 한마디가 큰 힘이 되었습니다.' : (d1 ? '남겨 주신 말씀에 힘을 얻었습니다.' : '방문해 주신 것만으로도 큰 힘이 됩니다.'),
        '다음 방문 때도 정성껏 준비하겠습니다.',
        '감사합니다.',
        sig
      ]);

      clean = joinSentences([
        d1 ? q(d1) + ' 칭찬 감사합니다.'
          : (c.shortQuote ? q(c.shortQuote) + ' 남겨 주셔서 감사합니다.' : '방문해 주셔서 감사합니다.'),
        d2 ? q(d2) + '도 좋게 봐 주셔서 감사합니다.' : '',
        '다음 방문 때도 정성껏 준비하겠습니다.',
        sig
      ]);

      revisit = joinSentences([
        d1 ? q(d1) + ' 생각나실 때 편하게 찾아주세요.' : '언제든 편하게 다시 찾아주세요.',
        d2 ? q(d2) + '도 변함없이 준비해 두겠습니다.' : '',
        '다음 방문 때도 만족하실 수 있도록 정성껏 준비하겠습니다.',
        sig
      ]);
    } else {
      warm = joinSentences([
        d1 ? qj(d1, '이/가') + ' 마음에 드셨다니 진심으로 기쁩니다.'
          : (c.shortQuote ? q(c.shortQuote) + ' 한마디 남겨 주셔서 감사드립니다.' : '방문해 주셔서 감사드립니다.'),
        d2 ? q(d2) + '도 함께 기억해 주셔서 감사드립니다.' : '',
        c.shortQuote ? '그 한마디를 마음 깊이 새기겠습니다.' : (d1 ? '남겨 주신 말씀을 마음 깊이 새기겠습니다.' : '방문해 주신 것만으로도 큰 힘이 됩니다.'),
        '다음 방문 때에도 정성껏 준비해 모시겠습니다.',
        '감사합니다.',
        sig
      ]);

      clean = joinSentences([
        d1 ? q(d1) + '에 대한 칭찬 감사드립니다.'
          : (c.shortQuote ? q(c.shortQuote) + ' 남겨 주셔서 감사드립니다.' : '방문해 주셔서 감사드립니다.'),
        d2 ? q(d2) + '에 대해서도 좋은 말씀 주셔서 감사드립니다.' : '',
        '다음 방문 때에도 정성껏 모시겠습니다.',
        sig
      ]);

      revisit = joinSentences([
        d1 ? q(d1) + ' 생각나실 때 언제든 편하게 방문해 주십시오.' : '언제든 편하게 다시 방문해 주십시오.',
        d2 ? q(d2) + '도 변함없이 준비해 두겠습니다.' : '',
        '다음 방문 때에도 만족하실 수 있도록 정성껏 모시겠습니다.',
        sig
      ]);
    }
    return makeVersions(c, [warm, clean, revisit]);
  }

  /* ----- 4점 ----- */
  function fourStarVersions(c) {
    var d1 = c.d1, d2 = c.d2, sig = signature(c), tone = c.tone;
    var warm, clean, revisit;

    if (tone === 'friendly') {
      warm = joinSentences([
        d1 ? qj(d1, '을/를') + ' 좋게 봐 주셔서 감사해요.' : '방문해 주셔서 감사해요.',
        d2 ? q(d2) + '도 기억해 주셔서 기뻤어요.' : '',
        '아쉬우셨던 부분은 말씀해 주신 덕분에 알게 됐어요.',
        '더 꼼꼼히 챙겨서 다음에는 더 나은 모습으로 뵙겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '방문해 주셔서 감사해요.',
        d1 ? qj(d1, '을/를') + ' 좋게 봐 주셔서 기뻤어요.' : '',
        '아쉬웠던 부분은 더 꼼꼼히 챙기겠습니다.',
        '다음에 더 나은 모습으로 뵙겠습니다!',
        sig
      ]);
      revisit = joinSentences([
        d1 ? qj(d1, '이/가') + ' 기억에 남으셨다니 다행이에요.' : '',
        '다음에 오실 때는 더 만족하실 수 있게 준비해 둘게요.',
        '편하게 다시 찾아주세요!',
        sig
      ]);
    } else if (tone === 'plain') {
      warm = joinSentences([
        d1 ? qj(d1, '을/를') + ' 좋게 봐 주셔서 감사합니다.' : '방문해 주셔서 감사합니다.',
        d2 ? q(d2) + '도 기억해 주셔서 감사합니다.' : '',
        '아쉬우셨던 부분은 말씀해 주신 덕분에 알게 되었습니다.',
        '더 꼼꼼히 챙겨 다음에는 더 나은 모습으로 뵙겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '방문해 주셔서 감사합니다.',
        d1 ? qj(d1, '을/를') + ' 좋게 봐 주셔서 감사합니다.' : '',
        '아쉬웠던 부분은 개선하겠습니다.',
        '다음에 더 나은 모습으로 뵙겠습니다.',
        sig
      ]);
      revisit = joinSentences([
        d1 ? qj(d1, '이/가') + ' 기억에 남으셨다니 다행입니다.' : '',
        '다음 방문 때는 더 만족하실 수 있도록 준비하겠습니다.',
        '편하게 다시 찾아주세요.',
        sig
      ]);
    } else {
      warm = joinSentences([
        d1 ? qj(d1, '을/를') + ' 좋게 평가해 주셔서 감사드립니다.' : '방문해 주셔서 감사드립니다.',
        d2 ? q(d2) + '도 기억해 주셔서 감사드립니다.' : '',
        '아쉬우셨던 부분은 겸허히 새겨 더 꼼꼼히 챙기겠습니다.',
        '다음에는 더 나은 모습으로 모시겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '방문해 주셔서 감사드립니다.',
        d1 ? qj(d1, '을/를') + ' 좋게 평가해 주셔서 감사드립니다.' : '',
        '아쉬우셨던 부분은 겸허히 받아들여 개선하겠습니다.',
        '다음에는 더 나은 모습으로 모시겠습니다.',
        sig
      ]);
      revisit = joinSentences([
        d1 ? qj(d1, '이/가') + ' 기억에 남으셨다니 다행입니다.' : '',
        '다음 방문 때에는 더 만족하실 수 있도록 정성껏 준비하겠습니다.',
        '편하게 다시 방문해 주십시오.',
        sig
      ]);
    }
    return makeVersions(c, [warm, clean, revisit]);
  }

  /* ----- 3점 (좋았던 점 + 아쉬운 점) ----- */
  function threeStarVersions(c) {
    var d1 = c.d1, sig = signature(c), tone = c.tone;
    var warm, clean, defense;

    if (tone === 'friendly') {
      warm = joinSentences([
        '기대하고 찾아주셨을 텐데 아쉬운 마음으로 나가시게 해드려 죄송해요.',
        d1 ? q(d1) + ' 부분은 좋게 봐 주셔서 감사해요.' : '',
        '부족했던 부분은 말씀해 주신 덕분에 알게 됐어요.',
        '더 꼼꼼히 챙겨 다음에는 더 나은 모습으로 뵙겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '소중한 의견 감사해요.',
        d1 ? q(d1) + ' 부분은 좋게 봐 주셔서 감사해요.' : '',
        '부족했던 부분은 더 꼼꼼히 챙기겠습니다.',
        '다음에 더 나은 모습으로 뵙겠습니다!',
        sig
      ]);
      defense = joinSentences([
        d1 ? '말씀해 주신 ' + q(d1) + ' 부분은 더 세심하게 챙겼어야 했는데 부족했어요.' : '말씀해 주신 부분은 더 세심하게 챙겼어야 했는데 부족했어요.',
        '같은 아쉬움이 반복되지 않도록 매장 준비를 다시 점검하겠습니다.',
        '확인이 필요한 부분이 있으시면 편하게 연락 주세요.',
        '다시 찾아주시면 더 나은 모습으로 보답할게요!',
        sig
      ]);
    } else if (tone === 'plain') {
      warm = joinSentences([
        '기대하고 찾아주셨을 텐데 아쉬운 마음으로 나가시게 해드려 죄송합니다.',
        d1 ? q(d1) + ' 부분은 좋게 봐 주셔서 감사합니다.' : '',
        '부족했던 부분은 말씀해 주신 덕분에 알게 되었습니다.',
        '더 꼼꼼히 챙겨 다음에는 더 나은 모습으로 뵙겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '소중한 의견 감사합니다.',
        d1 ? q(d1) + ' 부분은 좋게 봐 주셔서 감사합니다.' : '',
        '부족했던 부분은 더 꼼꼼히 챙겨 개선하겠습니다.',
        '다음에 더 나은 모습으로 뵙겠습니다.',
        sig
      ]);
      defense = joinSentences([
        d1 ? '말씀해 주신 ' + q(d1) + ' 부분은 더 세심하게 챙겼어야 했는데 부족했습니다.' : '말씀해 주신 부분은 더 세심하게 챙겼어야 했는데 부족했습니다.',
        '같은 아쉬움이 반복되지 않도록 매장 준비를 다시 점검하겠습니다.',
        '확인이 필요한 부분이 있으시면 매장으로 연락 주시면 안내드리겠습니다.',
        '다시 찾아주시면 더 나은 모습으로 보답하겠습니다.',
        sig
      ]);
    } else {
      warm = joinSentences([
        '기대하고 찾아주셨을 텐데 아쉬운 마음으로 나가시게 해드려 송구합니다.',
        d1 ? q(d1) + ' 부분은 좋게 평가해 주셔서 감사드립니다.' : '',
        '부족했던 부분은 말씀해 주신 덕분에 알게 되었습니다.',
        '더 꼼꼼히 챙겨 다음에는 더 나은 모습으로 모시겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '소중한 의견 감사드립니다.',
        d1 ? q(d1) + ' 부분은 좋게 평가해 주셔서 감사드립니다.' : '',
        '부족했던 부분은 겸허히 새겨 개선하겠습니다.',
        '다음에는 더 나은 모습으로 모시겠습니다.',
        sig
      ]);
      defense = joinSentences([
        d1 ? '말씀해 주신 ' + q(d1) + ' 부분은 더 세심하게 챙겼어야 했는데 부족했습니다.' : '말씀해 주신 부분은 더 세심하게 챙겼어야 했는데 부족했습니다.',
        '같은 아쉬움이 반복되지 않도록 매장 준비를 다시 점검하겠습니다.',
        '확인이 필요한 부분이 있으시면 매장으로 연락 주시면 성심껏 안내드리겠습니다.',
        '다시 찾아주시면 더 나은 모습으로 보답하겠습니다.',
        sig
      ]);
    }
    return makeVersions(c, [warm, clean, defense]);
  }

  /* ----- 1~2점 컴플레인 (사과 → 원인 → 조치, 보상 지어내지 않음) ----- */
  function complaintVersions(c) {
    var typeKey = detectComplaintType(c.review);
    var type = COMPLAINT_TYPES[typeKey] || COMPLAINT_TYPES.general;
    var sig = signature(c);
    var tone = c.tone;
    var warm, clean, defense;
    var cF = type.context(c);

    if (tone === 'friendly') {
      warm = joinSentences([
        '정말 죄송해요.',
        cF,
        type.causeF,
        type.actionF + '.',
        '다시 한 번 고개 숙여 사과드려요.',
        '확인이 필요한 부분이 있으시면 매장으로 편하게 연락 주세요.',
        sig
      ]);
      clean = joinSentences([
        '불편을 드려 죄송해요.',
        type.causeF,
        type.actionF + '.',
        '소중한 의견 감사합니다.',
        sig
      ]);
      defense = joinSentences([
        '정말 죄송해요.',
        cF,
        type.causeF,
        '같은 일이 반복되지 않도록 ' + type.actionF + '.',
        '다시 찾아주시면 더 나은 모습으로 보답할게요.',
        '확인이 필요한 부분은 매장으로 편하게 연락 주세요.',
        sig
      ]);
    } else if (tone === 'plain') {
      warm = joinSentences([
        '정말 죄송합니다.',
        cF,
        type.causeP,
        type.actionP + '.',
        '다시 한 번 고개 숙여 사과드립니다.',
        '확인이 필요한 부분이 있으시면 매장으로 연락 주시면 안내드리겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '불편을 드려 죄송합니다.',
        type.causeP,
        type.actionP + '.',
        '소중한 의견 감사합니다.',
        sig
      ]);
      defense = joinSentences([
        '죄송합니다.',
        cF,
        type.causeP,
        '같은 일이 반복되지 않도록 ' + type.actionP + '.',
        '다시 찾아주시면 더 나은 모습으로 보답하겠습니다.',
        '확인이 필요한 부분은 매장으로 연락 주시면 안내드리겠습니다.',
        sig
      ]);
    } else {
      warm = joinSentences([
        '고개 숙여 사과드립니다.',
        cF,
        type.causeP,
        type.actionP + '.',
        '다시 한 번 사과드리며, 확인이 필요한 부분은 매장으로 연락 주시면 성심껏 안내드리겠습니다.',
        sig
      ]);
      clean = joinSentences([
        '불편을 드려 송구합니다.',
        type.causeP,
        type.actionP + '.',
        '소중한 의견 감사드립니다.',
        sig
      ]);
      defense = joinSentences([
        '고개 숙여 사과드립니다.',
        cF,
        type.causeP,
        '같은 일이 반복되지 않도록 ' + type.actionP + '.',
        '다시 찾아주시면 더 나은 모습으로 보답하겠습니다.',
        '확인이 필요한 부분은 매장으로 연락 주시면 성심껏 안내드리겠습니다.',
        sig
      ]);
    }

    return {
      versions: makeVersions(c, [warm, clean, defense]),
      meta: {
        complaintType: typeKey,
        complaintName: type.name,
        extraTip: type.tip || ''
      }
    };
  }

  function generateReview(input) {
    var c = buildReviewContext(input || {});
    var meta = {
      rating: c.rating,
      industry: c.industry,
      industryName: c.ind.industryLabel || c.ind.name,
      tone: c.tone,
      toneName: TONES[c.tone].name,
      store: c.store,
      source: 'rule',
      aiFallback: false,
      notices: [],
      extraTip: ''
    };
    var versions;

    if (c.rating <= 2) {
      var res = complaintVersions(c);
      versions = res.versions;
      meta.complaintType = res.meta.complaintType;
      meta.complaintName = res.meta.complaintName;
      meta.extraTip = res.meta.extraTip;
      meta.notices.push('별점 ' + c.rating + '점 리뷰는 ‘사과 → 원인 → 조치’ 순서로 만들었어요. 원인·조치 문장은 리뷰 표현을 바탕으로 한 예시이니, 실제 상황에 맞게 한 줄만 다듬어 주세요. 환불·쿠폰 같은 보상은 지어내지 않았습니다.');
    } else if (c.rating === 3) {
      versions = threeStarVersions(c);
      meta.notices.push('별점 3점은 좋았던 점과 아쉬운 점이 섞인 리뷰예요. 아쉬우셨던 부분을 더 꼼꼼히 챙기겠다는 약속 중심으로 만들었습니다.');
    } else if (c.rating === 4) {
      versions = fourStarVersions(c);
      meta.notices.push('별점 4점은 좋았던 점을 먼저 짚고, 아쉬웠던 부분은 개선 약속으로 마무리했어요.');
    } else {
      versions = fiveStarVersions(c);
      meta.notices.push(c.d1
        ? '리뷰에 적힌 디테일을 그대로 살려 담았어요. 사실과 다른 내용이 있으면 한 줄만 고쳐서 붙여넣어 주세요.'
        : '리뷰가 짧아 별점과 인사 중심으로 담았어요. 구체적인 메뉴가 기억나면 리뷰에 한 단어만 보태 주세요.');
    }

    return { versions: versions, meta: meta };
  }

  /* ============================================================
     5. 인스타·스레드·공지 문구 엔진
     ============================================================ */
  function splitContent(content) {
    var protectedText = content.replace(/(\d),(?=\d)/g, '$1\u0001');
    var lines = protectedText.split(/\n|[，、;；·]| \/ /);
    var out = [];

    function pushSegment(raw) {
      var s = raw.replace(/\u0001/g, ',').trim();
      s = s.replace(/^[\-•*]\s*/, '').replace(/[.。]+$/, '').trim();
      if (s) out.push(s);
    }

    lines.forEach(function (line) {
      var pieces = line.split(',');
      var buffer = '';
      pieces.forEach(function (piece, idx) {
        var candidate = buffer ? buffer + ',' + piece : piece;
        var trimmed = candidate.trim();
        if (idx === pieces.length - 1) {
          pushSegment(trimmed);
          return;
        }
        var next = (pieces[idx + 1] || '').trim();
        var head = trimmed.replace(/[.。]+$/, '');
        var endsComplete = /(요|다|까|죠|네|음|함|니다|세요)$/.test(head);
        var nextLooksDetail = /^[\d₩~]|^(원|개|시|분|%|~|-)/.test(next);
        if (endsComplete || nextLooksDetail) {
          pushSegment(trimmed);
          buffer = '';
        } else {
          buffer = candidate;
        }
      });
    });
    return out;
  }

  function finishSentence(s) {
    var t = String(s || '').trim();
    if (!t) return '';
    if (/[.!?~ㅋㅎㅠㅜ…\u{1F000}-\u{1FAFF}]$/u.test(t)) return t;
    return t + '.';
  }

  function isHolidayContent(content) {
    return /(휴무|휴점|쉴게요|쉽니다|쉬어요|쉬는|닫|명절|연휴|임시휴|정기휴)/.test(content);
  }

  function buildHook(topic, tone, ind, holiday) {
    if (topic === 'newmenu') {
      return tone === 'friendly' ? ind.newmenuFriendly : ind.newmenuPlain;
    }
    if (topic === 'hours') {
      if (holiday) {
        if (tone === 'friendly') return '휴무 안내드릴게요';
        if (tone === 'plain') return '휴무 안내드립니다.';
        return '휴무 일정을 안내드립니다.';
      }
      if (tone === 'friendly') return '영업시간 안내드릴게요';
      if (tone === 'plain') return '영업시간을 안내드립니다.';
      return '영업 일정을 안내드립니다.';
    }
    if (topic === 'event') {
      if (tone === 'friendly') return '놓치면 아쉬운 이벤트 소식이에요';
      if (tone === 'plain') return '이벤트 소식을 안내드립니다.';
      return '이벤트를 안내드립니다.';
    }
    if (tone === 'friendly') return ind.dailyTitle;
    if (tone === 'plain') return ind.dailyTitle + '.';
    return ind.dailyTitle + '를 전해드립니다.';
  }

  function buildClosing(topic, tone) {
    var map = {
      newmenu: {
        friendly: '편하게 즐겨 주세요 :)',
        plain: '많은 관심 부탁드립니다.',
        formal: '많은 관심 부탁드립니다.'
      },
      hours: {
        friendly: '방문에 착오 없으시길 바라요.',
        plain: '방문에 착오 없으시길 바랍니다.',
        formal: '방문에 착오 없으시길 바랍니다.'
      },
      event: {
        friendly: '많은 참여 부탁드려요!',
        plain: '많은 참여 부탁드립니다.',
        formal: '많은 참여 부탁드립니다.'
      },
      daily: {
        friendly: '오늘도 좋은 하루 보내세요 :)',
        plain: '방문해 주시면 정성껏 맞이하겠습니다.',
        formal: '오늘도 좋은 하루 보내시길 바랍니다.'
      }
    };
    return map[topic][tone] || '';
  }

  function buildCta(topic, tone, channel) {
    if (channel === 'threads') {
      if (topic === 'newmenu') {
        return tone === 'friendly' ? '여러분은 어떤 점이 궁금하세요? 댓글로 알려 주세요 :)' : '궁금한 점은 댓글로 남겨 주세요.';
      }
      if (topic === 'hours') {
        return tone === 'friendly' ? '참고해 주세요!' : '확인 부탁드립니다.';
      }
      if (topic === 'event') {
        return tone === 'friendly' ? '어떤 혜택이 좋으세요? 댓글로 알려 주세요 :)' : '문의는 댓글로 남겨 주세요.';
      }
      return tone === 'friendly' ? '오늘 하루는 어떠셨나요? 댓글로 알려 주세요 :)' : '오늘의 하루를 댓글로 남겨 주세요.';
    }
    if (topic === 'newmenu') {
      if (tone === 'friendly') return '궁금한 점은 편하게 DM이나 댓글 남겨 주세요.';
      if (tone === 'plain') return '문의는 DM이나 댓글로 부탁드립니다.';
      return '문의는 DM 또는 댓글로 부탁드립니다.';
    }
    if (topic === 'hours') {
      if (tone === 'friendly') return '궁금한 점은 편하게 문의해 주세요.';
      if (tone === 'plain') return '문의는 DM으로 부탁드립니다.';
      return '문의는 DM으로 부탁드립니다.';
    }
    if (topic === 'event') {
      if (tone === 'friendly') return '자세한 내용은 편하게 DM 주세요!';
      if (tone === 'plain') return '자세한 내용은 DM으로 문의해 주세요.';
      return '자세한 내용은 DM으로 문의해 주시기 바랍니다.';
    }
    if (tone === 'friendly') return '오늘도 놀러 오세요!';
    if (tone === 'plain') return '방문을 환영합니다.';
    return '방문해 주시길 바랍니다.';
  }

  var AREA_NAMES = [
    '연남', '홍대', '강남', '역삼', '선릉', '판교', '성수', '을지로', '종로', '명동', '이태원', '한남',
    '압구정', '신사', '잠실', '건대', '합정', '망원', '상수', '여의도', '서면', '해운대', '광안리',
    '전포', '부평', '수원', '일산', '분당', '송도', '동탄', '대전', '대구', '광주'
  ];

  var INDUSTRY_TAGS = {
    cafe: ['#카페', '#카페스타그램'],
    restaurant: ['#맛집', '#맛집추천'],
    salon: ['#미용실', '#헤어스타일'],
    nail_pilates: ['#뷰티', '#관리'],
    other: ['#동네가게', '#매장']
  };

  var TOPIC_TAGS = {
    newmenu: ['#신메뉴', '#신상메뉴'],
    hours: ['#영업시간', '#휴무안내'],
    event: ['#이벤트', '#매장이벤트'],
    daily: ['#일상', '#매장일상']
  };

  var FILLER_TAGS = {
    newmenu: ['#신메뉴추천', '#오늘의추천', '#시즌메뉴'],
    hours: ['#영업안내', '#매장안내', '#휴무일정'],
    event: ['#이벤트소식', '#좋은소식', '#매장이벤트'],
    daily: ['#매장일상', '#하루기록', '#동네가게']
  };

  function cleanTag(text) {
    var t = String(text || '').replace(/[#\s]/g, '').replace(/[^\uAC00-\uD7A3a-zA-Z0-9]/g, '');
    if (!t) return '';
    return '#' + cut(t, 14);
  }

  function buildHashtags(params) {
    var store = params.store, industry = params.industry, topic = params.topic, channel = params.channel, content = params.content;
    var head = [];
    var kw = [];
    var rest = [];
    function clean(tag) { return cleanTag(tag); }
    function push(arr, tag) {
      var c = clean(tag);
      if (!c) return;
      if (arr.indexOf(c) === -1) arr.push(c);
    }

    push(head, store && store !== '저희 매장' ? store : '');
    var compact = store.replace(/\s+/g, '');
    for (var i = 0; i < AREA_NAMES.length; i++) {
      if (compact.indexOf(AREA_NAMES[i]) >= 0) { push(head, AREA_NAMES[i]); break; }
    }

    var kwHits = matchLexicon(stripEmoji(content), 2);
    kwHits.forEach(function (h) { push(kw, h.term); });
    if (!kwHits.length) {
      var toks = extractTokens(stripEmoji(content));
      toks.forEach(function (t) {
        if (kw.length < 2 && !/^\d/.test(t) && t.length >= 2) push(kw, t);
      });
    }

    var indTags = INDUSTRY_TAGS[industry] || INDUSTRY_TAGS.other;
    if (industry === 'nail_pilates') {
      var hasNail = /(네일|젤|속눈썹|왁싱)/.test(content);
      var hasPil = /(필라테스|요가|수업|스트레칭|자세)/.test(content);
      if (hasNail) indTags = ['#네일', '#네일아트'];
      else if (hasPil) indTags = ['#필라테스', '#요가'];
    }

    var topicTags = (TOPIC_TAGS[topic] || []).slice();
    if (topic === 'hours' && isHolidayContent(content)) topicTags = ['#휴무안내', '#휴무', '#영업시간'];

    if (channel === 'notice') {
      /* 매장 공지에는 매장명·지역·주제 태그를 먼저 */
      topicTags.forEach(function (t) { push(rest, t); });
      kw.forEach(function (t) { push(rest, t); });
      indTags.forEach(function (t) { push(rest, t); });
    } else {
      kw.forEach(function (t) { push(rest, t); });
      indTags.forEach(function (t) { push(rest, t); });
      topicTags.forEach(function (t) { push(rest, t); });
    }

    var tags = head.concat(rest);
    var limit = channel === 'instagram' ? 8 : (channel === 'threads' ? 2 : 3);

    if (channel === 'instagram' && tags.length < 5) {
      (FILLER_TAGS[topic] || []).forEach(function (t) { push(tags, t); });
    }
    if (channel === 'instagram' && tags.length < 5) {
      ['#동네가게', '#소상공인', '#일상기록'].forEach(function (t) { push(tags, t); });
    }

    return tags.slice(0, limit);
  }

  function composeSocialBody(params) {
    var store = params.store, industryKey = params.industry, tone = params.tone, topic = params.topic, channel = params.channel;
    var ind = INDUSTRIES[industryKey];
    var segs = splitContent(params.content);
    var main = segs[0] || '';
    var rest = segs.slice(1);
    var holiday = topic === 'hours' && isHolidayContent(params.content);
    var hook = buildHook(topic, tone, ind, holiday);
    var closing = buildClosing(topic, tone);
    var cta = buildCta(topic, tone, channel);
    var lines = [];

    if (channel === 'notice') {
      var title = holiday ? '[휴무 안내]' : '[영업시간 안내]';
      if (topic === 'newmenu') title = '[신메뉴 안내]';
      else if (topic === 'event') title = '[이벤트 안내]';
      else if (topic === 'daily') title = '[매장 소식]';
      lines.push(title);
      lines.push(finishSentence(main));
      rest.forEach(function (s) { lines.push('\u00B7 ' + s); });
      lines.push(closing);
      lines.push('\u2014 ' + store + ' 드림');
      return lines.join('\n');
    }

    if (channel === 'threads') {
      lines.push(hook);
      lines.push(finishSentence(main));
      rest.forEach(function (s) { lines.push('\u00B7 ' + s); });
      lines.push('');
      lines.push(cta);
      return lines.join('\n');
    }

    /* instagram */
    lines.push(hook);
    lines.push('');
    lines.push(finishSentence(main));
    if (rest.length) {
      lines.push('');
      rest.forEach(function (s) { lines.push('\u00B7 ' + s); });
    }
    lines.push('');
    lines.push(closing);
    if (cta) {
      lines.push('');
      lines.push(cta);
    }
    return lines.join('\n');
  }

  function generateSocial(input) {
    var rawStore = oneLine(input.store);
    var store = cut(rawStore, 30) || '저희 매장';
    var industryKey = INDUSTRIES[input.industry] ? input.industry : 'other';
    var toneKey = TONES[input.tone] ? input.tone : 'friendly';
    var topicKey = TOPICS[input.topic] ? input.topic : 'newmenu';
    var channelKey = CHANNELS[input.channel] ? input.channel : 'instagram';
    var content = cut(norm(input.content), 500);

    var params = {
      store: store,
      industry: industryKey,
      tone: toneKey,
      topic: topicKey,
      channel: channelKey,
      content: content
    };

    var body = composeSocialBody(params);
    var hashtags = buildHashtags(params);

    return {
      body: body,
      hashtags: hashtags,
      full: body + '\n\n' + hashtags.join(' '),
      meta: {
        store: store,
        industry: industryKey,
        industryName: INDUSTRIES[industryKey].name,
        tone: toneKey,
        toneName: TONES[toneKey].name,
        topic: topicKey,
        topicName: TOPICS[topicKey].name,
        channel: channelKey,
        channelName: CHANNELS[channelKey].name,
        source: 'rule',
        aiFallback: false
      }
    };
  }

  /* ============================================================
     6. AI 모드 연동 (설정 시)
     ============================================================ */
  function aiAvailable() {
    return !!(CFG.aiEnabled && CFG.aiEndpoint && typeof window.fetch === 'function');
  }

  function callAI(payload) {
    return new Promise(function (resolve, reject) {
      var controller = (typeof window.AbortController === 'function') ? new window.AbortController() : null;
      var timer = window.setTimeout(function () {
        if (controller) { try { controller.abort(); } catch (e) { /* noop */ } }
        reject(new Error('timeout'));
      }, CFG.aiTimeoutMs || 20000);

      var options = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      };
      if (controller) options.signal = controller.signal;

      window.fetch(CFG.aiEndpoint, options)
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (json) {
          window.clearTimeout(timer);
          if (!json || json.ok !== true || !json.data) throw new Error('bad-response');
          resolve(json.data);
        })
        .catch(function (err) {
          window.clearTimeout(timer);
          reject(err);
        });
    });
  }

  function isValidAiReview(data, base) {
    if (!data || !Array.isArray(data.versions) || data.versions.length !== 3) return false;
    for (var i = 0; i < 3; i++) {
      var v = data.versions[i];
      var text = v && typeof v.text === 'string' ? v.text.trim() : (typeof v === 'string' ? v.trim() : '');
      if (text.length < 10) return false;
    }
    return true;
  }

  function isValidAiSocial(data) {
    if (!data || typeof data.body !== 'string' || data.body.trim().length < 10) return false;
    if (!Array.isArray(data.hashtags)) return false;
    return true;
  }

  function produceReview(input) {
    var local = generateReview(input);
    if (!aiAvailable()) {
      return Promise.resolve(local);
    }
    var payload = {
      mode: 'review',
      store: input.store || '',
      industry: local.meta.industry,
      tone: local.meta.tone,
      rating: local.meta.rating,
      review: input.review || ''
    };
    return callAI(payload).then(function (data) {
      if (!isValidAiReview(data, local)) throw new Error('invalid-ai-review');
      var texts = data.versions.map(function (v) { return typeof v === 'string' ? v.trim() : String(v.text || '').trim(); });
      var out = generateReview(input);
      out.versions = out.versions.map(function (ver, i) {
        ver.text = texts[i];
        return ver;
      });
      out.meta.source = 'ai';
      return out;
    }).catch(function () {
      local.meta.aiFallback = true;
      return local;
    });
  }

  function produceSocial(input) {
    var local = generateSocial(input);
    if (!aiAvailable()) {
      return Promise.resolve(local);
    }
    var payload = {
      mode: 'social',
      store: input.store || '',
      industry: local.meta.industry,
      tone: local.meta.tone,
      topic: local.meta.topic,
      channel: local.meta.channel,
      content: input.content || ''
    };
    return callAI(payload).then(function (data) {
      if (!isValidAiSocial(data)) throw new Error('invalid-ai-social');
      var out = generateSocial(input);
      out.body = data.body.trim();
      var tags = data.hashtags.map(function (t) { return cleanTag(String(t)); }).filter(Boolean);
      var merged = [];
      tags.forEach(function (t) { if (merged.indexOf(t) === -1) merged.push(t); });
      if (!merged.length) merged = out.hashtags;
      out.hashtags = merged;
      out.full = out.body + '\n\n' + out.hashtags.join(' ');
      out.meta.source = 'ai';
      return out;
    }).catch(function () {
      local.meta.aiFallback = true;
      return local;
    });
  }

  /* 디버그·검증용으로 엔진 공개 */
  window.GagemalEngine = {
    generateReview: generateReview,
    generateSocial: generateSocial,
    extractDetails: extractDetails,
    detectComplaintType: detectComplaintType,
    config: CFG
  };

  /* ============================================================
     7. UI — 상태 · 저장소
     ============================================================ */
  var state = {
    tab: 'review',
    results: { review: null, social: null },
    emptyMarkup: ''
  };

  var memUsage = null;
  var memPrefs = null;
  var memPro = false;

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function getUsage() {
    if (memUsage === null) {
      var raw = storageGet(STORAGE.usage);
      var n = parseInt(raw, 10);
      memUsage = (isNaN(n) || n < 0) ? 0 : n;
    }
    return memUsage;
  }

  function setUsage(n) {
    memUsage = n;
    storageSet(STORAGE.usage, String(n));
  }

  function isPro() {
    if (storageGet(STORAGE.pro) === '1') return true;
    return memPro;
  }

  function setPro() {
    memPro = true;
    storageSet(STORAGE.pro, '1');
  }

  function limit() {
    var l = parseInt(CFG.freeLimit, 10);
    return (isNaN(l) || l < 0) ? 3 : l;
  }

  function remaining() {
    if (isPro()) return Infinity;
    return Math.max(0, limit() - getUsage());
  }

  function loadPrefs() {
    var raw = storageGet(STORAGE.prefs);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  function savePrefs() {
    var prefs = {
      store: storeInput ? storeInput.value : '',
      industry: checkedValue('industry') || 'cafe',
      tone: checkedValue('tone') || 'friendly'
    };
    storageSet(STORAGE.prefs, JSON.stringify(prefs));
  }

  function checkedValue(name) {
    var el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }

  /* ============================================================
     8. DOM 헬퍼
     ============================================================ */
  function $(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  var toastEl = $('toast');
  var toastTimer = null;
  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 3200);
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  function flashCopyButton(btn) {
    if (!btn) return;
    var original = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', original);
    btn.textContent = '복사됨 \u2713';
    btn.classList.add('is-done');
    window.setTimeout(function () {
      btn.textContent = original;
      btn.classList.remove('is-done');
    }, 1800);
  }

  function copyText(text, btn) {
    function done(ok) {
      if (ok) {
        toast('복사했어요! 붙여넣을 곳에 그대로 붙여넣어 주세요.');
        flashCopyButton(btn);
      } else {
        toast('복사가 안 됐어요. 문구를 길게 눌러 직접 선택해 주세요.');
      }
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(legacyCopy(text)); });
    } else {
      done(legacyCopy(text));
    }
  }

  function makeCopyButton(label, textGetter) {
    var btn = el('button', 'copy-btn', label || '복사');
    btn.type = 'button';
    btn.setAttribute('data-label', label || '복사');
    btn.addEventListener('click', function () { copyText(textGetter(), btn); });
    return btn;
  }

  /* ============================================================
     9. 렌더링
     ============================================================ */
  var resultsEl, emptyMarkup;

  function starString(rating) {
    var s = '';
    for (var i = 1; i <= 5; i++) s += i <= rating ? '★' : '☆';
    return s;
  }

  function renderEmpty() {
    resultsEl.innerHTML = state.emptyMarkup;
    setEngineBadge('스마트 엔진 · 무료');
  }

  function setEngineBadge(text) {
    var badge = $('engineBadge');
    if (badge) badge.textContent = text;
  }

  function renderReviewResult(result) {
    var meta = result.meta;
    resultsEl.textContent = '';

    var block = el('div', 'result-block');

    var head = el('div', 'result-head');
    var headLeft = el('div');
    headLeft.appendChild(el('p', 'result-eyebrow', '리뷰 답글 3가지'));
    headLeft.appendChild(el('h4', 'result-title', '별점 ' + meta.rating + '점 · ' + meta.industryName + ' · ' + meta.toneName));
    head.appendChild(headLeft);

    var allText = function () {
      return result.versions.map(function (v) { return v.badge + '. ' + v.title + '\n' + v.text; }).join('\n\n');
    };
    var topCopyAll = makeCopyButton('3개 한 번에 복사', allText);
    topCopyAll.className = 'btn btn-ghost btn-sm copy-all-btn';
    topCopyAll.removeAttribute('data-label');
    head.appendChild(topCopyAll);
    block.appendChild(head);

    var reviewBox = el('div', 'result-review');
    var starsSpan = el('span', 'stars-inline', starString(meta.rating));
    starsSpan.setAttribute('aria-label', '별점 ' + meta.rating + '점');
    reviewBox.appendChild(starsSpan);
    var reviewSnippet = cut(oneLine(result_reviewText(result)), 140);
    if (reviewSnippet) {
      reviewBox.appendChild(document.createTextNode('  \u201C' + reviewSnippet + (oneLine(result_reviewText(result)).length > 140 ? '\u2026' : '') + '\u201D'));
    }
    block.appendChild(reviewBox);

    var notes = el('div', 'result-notes');
    (meta.notices || []).forEach(function (n) {
      notes.appendChild(el('p', 'note', n));
    });
    if (meta.extraTip) notes.appendChild(el('p', 'note note-soft', meta.extraTip));
    if (notes.childNodes.length) block.appendChild(notes);

    var list = el('ol', 'version-list');
    result.versions.forEach(function (v, index) {
      var card = el('li', 'version-card' + (index === 0 ? ' is-primary' : ''));
      card.setAttribute('data-version', v.id);
      var vHead = el('div', 'version-head');
      vHead.appendChild(el('span', 'version-badge', v.badge));
      vHead.appendChild(el('h5', 'version-name', v.title));
      vHead.appendChild(el('span', 'version-sub', v.sub));
      var copyBtn = makeCopyButton('복사', function () { return v.text; });
      vHead.appendChild(copyBtn);
      card.appendChild(vHead);
      card.appendChild(el('p', 'version-text', v.text));
      var foot = el('div', 'version-foot');
      foot.appendChild(el('span', '', v.text.replace(/\s/g, '').length + '자'));
      foot.appendChild(el('span', '', '그대로 복사해서 붙여넣어 주세요'));
      card.appendChild(foot);
      list.appendChild(card);
    });
    block.appendChild(list);

    var actions = el('div', 'result-actions');
    var bottomCopyAll = makeCopyButton('3개 한 번에 복사', allText);
    bottomCopyAll.className = 'btn btn-ghost btn-sm copy-all-btn';
    bottomCopyAll.removeAttribute('data-label');
    actions.appendChild(bottomCopyAll);
    block.appendChild(actions);

    resultsEl.appendChild(block);

    if (meta.source === 'ai') setEngineBadge('AI 문구 모드');
    else if (meta.aiFallback) setEngineBadge('기본 엔진 (AI 연결 안 됨)');
    else setEngineBadge('스마트 엔진 · 무료');
  }

  /* 리뷰 원문은 렌더링 시점의 결과에 저장해 둔 값을 사용 */
  function result_reviewText(result) {
    if (result.meta && typeof result.meta.review === 'string') return result.meta.review;
    return (result.meta && result.meta.reviewPreview) || '';
  }

  function renderSocialResult(result) {
    var meta = result.meta;
    resultsEl.textContent = '';

    var block = el('div', 'result-block');

    var head = el('div', 'result-head');
    var headLeft = el('div');
    headLeft.appendChild(el('p', 'result-eyebrow', '인스타·스레드·공지 문구'));
    headLeft.appendChild(el('h4', 'result-title', meta.topicName + ' · ' + meta.channelName + ' · ' + meta.toneName));
    head.appendChild(headLeft);
    var topCopyAll = makeCopyButton('본문+해시태그 복사', function () { return result.full; });
    topCopyAll.className = 'btn btn-ghost btn-sm copy-all-btn';
    topCopyAll.removeAttribute('data-label');
    head.appendChild(topCopyAll);
    block.appendChild(head);

    var notes = el('div', 'result-notes');
    notes.appendChild(el('p', 'note note-soft', '적어 주신 내용만 사용했어요. 가격·기간·혜택이 적어 주신 그대로 들어갔는지 게시 전 한 번 확인해 주세요.'));
    block.appendChild(notes);

    /* 본문 카드 */
    var bodyCard = el('section', 'social-card is-primary');
    var bodyHead = el('div', 'version-head');
    bodyHead.appendChild(el('span', 'version-badge', '본문'));
    bodyHead.appendChild(el('h5', 'version-name', meta.channelName === 'notice' ? '매장 공지' : (meta.channelName === 'threads' ? '스레드 본문' : '피드 본문')));
    bodyHead.appendChild(makeCopyButton('복사', function () { return result.body; }));
    bodyCard.appendChild(bodyHead);
    var bodyText = el('p', 'social-text', result.body);
    bodyCard.appendChild(bodyText);
    var bodyFoot = el('div', 'version-foot');
    bodyFoot.appendChild(el('span', '', result.body.replace(/\s/g, '').length + '자'));
    bodyFoot.appendChild(el('span', '', '줄바꿈 그대로 유지돼요'));
    bodyCard.appendChild(bodyFoot);
    block.appendChild(bodyCard);

    /* 해시태그 카드 */
    var tagCard = el('section', 'social-card');
    var tagHead = el('div', 'version-head');
    tagHead.appendChild(el('span', 'version-badge', '태그'));
    tagHead.appendChild(el('h5', 'version-name', '해시태그 세트'));
    tagHead.appendChild(el('span', 'version-sub', result.hashtags.length + '개'));
    tagHead.appendChild(makeCopyButton('복사', function () { return result.hashtags.join(' '); }));
    tagCard.appendChild(tagHead);
    tagCard.appendChild(el('p', 'hashtag-text', result.hashtags.join(' ')));
    block.appendChild(tagCard);

    var actions = el('div', 'result-actions');
    var bottomCopyAll = makeCopyButton('본문+해시태그 복사', function () { return result.full; });
    bottomCopyAll.className = 'btn btn-ghost btn-sm copy-all-btn';
    bottomCopyAll.removeAttribute('data-label');
    actions.appendChild(bottomCopyAll);
    block.appendChild(actions);

    resultsEl.appendChild(block);

    if (meta.source === 'ai') setEngineBadge('AI 문구 모드');
    else if (meta.aiFallback) setEngineBadge('기본 엔진 (AI 연결 안 됨)');
    else setEngineBadge('스마트 엔진 · 무료');
  }

  function renderCurrent() {
    var res = state.results[state.tab];
    if (!res) { renderEmpty(); return; }
    if (state.tab === 'review') renderReviewResult(res);
    else renderSocialResult(res);
  }

  function scrollToResults() {
    var panel = document.querySelector('.results-panel');
    if (!panel) return;
    var rect = panel.getBoundingClientRect();
    var inView = rect.top >= 0 && rect.top < (window.innerHeight || 800) * 0.75;
    if (!inView && typeof panel.scrollIntoView === 'function') {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /* ============================================================
     10. UI — 폼 · 탭 · 카운터 · 모달
     ============================================================ */
  var storeInput, reviewText, socialText;
  var generateReviewBtn, generateSocialBtn;

  function markInvalid(fieldEl, invalid) {
    if (!fieldEl) return;
    var wrap = fieldEl.closest ? fieldEl.closest('.field') : null;
    if (wrap) wrap.classList.toggle('is-invalid', invalid);
    fieldEl.setAttribute('aria-invalid', invalid ? 'true' : 'false');
  }

  function updateUsageUI() {
    var used = getUsage();
    var lim = limit();
    var rem = remaining();
    var pro = isPro();

    var headerRemaining = $('headerRemaining');
    var pill = $('usagePill');
    if (headerRemaining) headerRemaining.textContent = pro ? '\u221E' : String(rem);
    if (pill) {
      pill.classList.toggle('is-empty', !pro && rem <= 0);
      pill.setAttribute('aria-label', pro ? 'Pro 무제한 사용 중' : '무료 체험 ' + rem + '회 남음');
    }

    var lines = Array.prototype.slice.call(document.querySelectorAll('.usage-line'));
    lines.forEach(function (line) {
      if (!line) return;
      line.classList.toggle('is-empty', !pro && rem <= 0);
      if (pro) {
        line.textContent = 'Pro 무제한 이용 중 \u00B7 횟수 제한이 없어요';
      } else if (rem <= 0) {
        line.textContent = '무료 체험을 모두 사용했어요. Pro로 횟수 제한 없이 이어서 쓰세요.';
      } else {
        line.textContent = '무료 체험 ' + used + ' / ' + lim + '회 사용 \u00B7 ' + rem + '회 남음';
      }
    });
  }

  function consumeUsage() {
    if (isPro()) return;
    setUsage(getUsage() + 1);
    updateUsageUI();
  }

  function canGenerate() {
    if (remaining() > 0) return true;
    openProModal('limit');
    toast('무료 체험을 모두 사용했어요. Pro로 횟수 제한 없이 이어서 쓰세요.');
    return false;
  }

  function collectReviewInput() {
    return {
      store: storeInput ? storeInput.value : '',
      industry: checkedValue('industry') || 'cafe',
      tone: checkedValue('tone') || 'friendly',
      rating: parseInt(checkedValue('rating'), 10) || 5,
      review: reviewText ? reviewText.value : ''
    };
  }

  function collectSocialInput() {
    return {
      store: storeInput ? storeInput.value : '',
      industry: checkedValue('industry') || 'cafe',
      tone: checkedValue('tone') || 'friendly',
      topic: checkedValue('topic') || 'newmenu',
      channel: checkedValue('channel') || 'instagram',
      content: socialText ? socialText.value : ''
    };
  }

  function setBusy(btn, busy, busyLabel) {
    if (!btn) return;
    if (busy) {
      if (!btn.getAttribute('data-original-label')) btn.setAttribute('data-original-label', btn.textContent);
      btn.disabled = true;
      btn.textContent = busyLabel || '만드는 중\u2026';
    } else {
      btn.disabled = false;
      var orig = btn.getAttribute('data-original-label');
      if (orig) btn.textContent = orig;
    }
  }

  function handleGenerateReview() {
    var review = reviewText ? reviewText.value.trim() : '';
    if (review.length < 2) {
      markInvalid(reviewText, true);
      toast('리뷰 내용을 먼저 붙여넣어 주세요.');
      if (reviewText) reviewText.focus();
      return;
    }
    markInvalid(reviewText, false);
    if (!canGenerate()) return;

    var input = collectReviewInput();
    setBusy(generateReviewBtn, true, '답글 만드는 중\u2026');

    produceReview(input).then(function (result) {
      result.meta.review = cut(review, 160);
      state.results.review = result;
      consumeUsage();
      if (state.tab === 'review') renderReviewResult(result);
      scrollToResults();
    }).then(function () {
      setBusy(generateReviewBtn, false);
    }, function () {
      setBusy(generateReviewBtn, false);
      toast('문구를 만드는 중에 문제가 생겼어요. 다시 한 번 눌러 주세요.');
    });
  }

  function handleGenerateSocial() {
    var content = socialText ? socialText.value.trim() : '';
    if (content.length < 2) {
      markInvalid(socialText, true);
      toast('알리고 싶은 내용을 먼저 적어 주세요.');
      if (socialText) socialText.focus();
      return;
    }
    markInvalid(socialText, false);
    if (!canGenerate()) return;

    var input = collectSocialInput();
    setBusy(generateSocialBtn, true, '문구 만드는 중\u2026');

    produceSocial(input).then(function (result) {
      state.results.social = result;
      consumeUsage();
      if (state.tab === 'social') renderSocialResult(result);
      scrollToResults();
    }).then(function () {
      setBusy(generateSocialBtn, false);
    }, function () {
      setBusy(generateSocialBtn, false);
      toast('문구를 만드는 중에 문제가 생겼어요. 다시 한 번 눌러 주세요.');
    });
  }

  function selectTab(name) {
    state.tab = name === 'social' ? 'social' : 'review';
    var tabReview = $('tabReview'), tabSocial = $('tabSocial');
    var panelReview = $('panelReview'), panelSocial = $('panelSocial');
    var isReview = state.tab === 'review';
    if (tabReview) { tabReview.setAttribute('aria-selected', isReview ? 'true' : 'false'); tabReview.tabIndex = isReview ? 0 : -1; }
    if (tabSocial) { tabSocial.setAttribute('aria-selected', isReview ? 'false' : 'true'); tabSocial.tabIndex = isReview ? -1 : 0; }
    if (panelReview) panelReview.hidden = !isReview;
    if (panelSocial) panelSocial.hidden = isReview;
    renderCurrent();
  }

  /* ----- Pro modal ----- */
  var modalEl, modalCard, lastFocus = null;

  function checkoutUrl() {
    var urls = [CFG.polarCheckoutUrl, CFG.paymentLinkUrl];
    for (var i = 0; i < urls.length; i++) {
      if (typeof urls[i] === 'string' && /^https?:\/\//i.test(urls[i].trim())) return urls[i].trim();
    }
    return '';
  }

  function buildApplyMailto() {
    var store = storeInput ? storeInput.value.trim() : '';
    var subject = '[가게말 Pro 신청] ' + (store || '매장명 미입력');
    var lines = [
      '매장명: ' + (store || '(미입력)'),
      '업종: ' + (INDUSTRIES[checkedValue('industry')] || INDUSTRIES.other).name,
      '신청 플랜: ' + (CFG.pro && CFG.pro.name ? CFG.pro.name : '가게말 Pro') + ' (' + ((CFG.pro && CFG.pro.priceLabel) || '월 19,900원') + ')',
      '',
      '안녕하세요, 가게말 Pro를 신청하고 싶습니다. 결제 방법을 안내해 주세요.',
      '— 가게말 Pro 모달에서 신청'
    ];
    return 'mailto:' + CFG.contactEmail + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(lines.join('\n'));
  }

  function openProModal(reason) {
    if (!modalEl) return;
    lastFocus = document.activeElement;
    modalEl.hidden = false;
    document.body.classList.add('is-modal-open');

    var reasonEl = $('proModalReason');
    if (reasonEl) {
      if (reason === 'limit') {
        reasonEl.textContent = '무료 체험 ' + limit() + '회를 모두 사용했어요. Pro로 바꾸면 리뷰 답글 3가지 버전과 인스타·스레드·공지 문구를 횟수 제한 없이 만들 수 있습니다.';
        reasonEl.classList.add('is-limit');
      } else {
        reasonEl.textContent = '무료 체험 ' + limit() + '회를 다 쓰기 전에도 언제든 Pro로 바꿀 수 있어요. 리뷰 답글 3가지 버전과 인스타·스레드·공지 문구를 횟수 제한 없이 만드세요.';
        reasonEl.classList.remove('is-limit');
      }
    }

    var url = checkoutUrl();
    var checkoutLink = $('checkoutLink');
    var emailBtn = $('emailApplyBtn');
    var payNote = $('modalPaymentNote');

    if (url) {
      if (checkoutLink) { checkoutLink.hidden = false; checkoutLink.href = url; checkoutLink.textContent = '결제 페이지로 이동 (' + ((CFG.pro && CFG.pro.priceLabel) || '월 19,900원') + ')'; }
      if (emailBtn) { emailBtn.className = 'btn btn-ghost btn-block'; emailBtn.textContent = '이메일로 문의하기'; }
      if (payNote) payNote.hidden = true;
    } else {
      if (checkoutLink) { checkoutLink.hidden = true; checkoutLink.setAttribute('href', '#'); }
      if (emailBtn) { emailBtn.className = 'btn btn-primary btn-lg btn-block'; emailBtn.textContent = '이메일로 Pro 신청하기'; }
      if (payNote) payNote.hidden = false;
    }

    var unlockBox = $('unlockBox');
    if (unlockBox) unlockBox.hidden = !(typeof CFG.proUnlockCode === 'string' && CFG.proUnlockCode.trim().length > 0);

    if (modalCard && typeof modalCard.focus === 'function') modalCard.focus();
  }

  function closeProModal() {
    if (!modalEl || modalEl.hidden) return;
    modalEl.hidden = true;
    document.body.classList.remove('is-modal-open');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  function tryUnlock() {
    var input = $('unlockCodeInput');
    var hint = $('unlockHint');
    var expected = typeof CFG.proUnlockCode === 'string' ? CFG.proUnlockCode.trim() : '';
    var value = input ? input.value.trim() : '';
    if (expected && value && value === expected) {
      setPro();
      closeProModal();
      updateUsageUI();
      toast('Pro가 열렸어요! 이제 횟수 제한 없이 사용할 수 있습니다.');
    } else if (hint) {
      hint.textContent = '코드가 맞지 않아요. 결제 후 받은 코드를 다시 확인해 주세요.';
    }
  }

  /* ============================================================
     11. 샘플
     ============================================================ */
  var REVIEW_SAMPLES = [
    { rating: 5, industry: 'cafe', text: '주말에 갔는데 딸기라떼 진짜 맛있어요! 창가 자리도 아늑하고 사장님도 너무 친절하셔서 기분 좋게 나왔어요 :)' },
    { rating: 2, industry: 'restaurant', text: '배달 받았는데 국물이 반이나 쏟아져 있고 면도 다 불어서 왔어요. 2만 원 넘게 쓴 게 너무 아깝네요.' },
    { rating: 4, industry: 'salon', text: '레이어드 컷 마음에 들어요. 원장님이 상담을 꼼꼼히 해 주셨어요. 다만 예약 시간보다 조금 기다렸어요.' },
    { rating: 1, industry: 'nail_pilates', text: '예약하고 갔는데 30분 넘게 기다렸어요. 네일도 금방 벗겨지고요.' }
  ];
  var reviewSampleIndex = 0;

  var SOCIAL_SAMPLES = [
    { topic: 'newmenu', channel: 'instagram', text: '겨울 한정 고구마 라떼 출시했어요. 국내산 고구마를 매일 아침 직접 쪄서 넣었어요. 12/20~1/31 판매, 6,500원' },
    { topic: 'hours', channel: 'notice', text: '12월 25일(목) 성탄절은 정기휴무입니다. 12월 26일(금)부터 정상 영업합니다.' },
    { topic: 'event', channel: 'instagram', text: '12월 한 달간 리뷰 작성 고객께 아메리카노 1잔 쿠폰을 드려요. 포토 리뷰 작성 후 계산대에서 보여주세요. 12/1~12/31' },
    { topic: 'daily', channel: 'threads', text: '오늘 아침 첫 배치 스콘 구웠어요. 버터 향 가득한데, 창가 자리에서 커피랑 같이 즐겨 보세요.' }
  ];
  var socialSampleIndex = 0;

  function applyReviewSample() {
    var s = REVIEW_SAMPLES[reviewSampleIndex % REVIEW_SAMPLES.length];
    reviewSampleIndex += 1;
    if (reviewText) { reviewText.value = s.text; markInvalid(reviewText, false); }
    var industryRadio = document.querySelector('input[name="industry"][value="' + s.industry + '"]');
    if (industryRadio) { industryRadio.checked = true; }
    var ratingRadio = document.querySelector('input[name="rating"][value="' + s.rating + '"]');
    if (ratingRadio) { ratingRadio.checked = true; }
    syncStars();
    updateRatingHint();
    savePrefs();
    toast('예시 리뷰를 넣었어요 · 별점 ' + s.rating + '점 · ' + INDUSTRIES[s.industry].name);
  }

  function applySocialSample() {
    var s = SOCIAL_SAMPLES[socialSampleIndex % SOCIAL_SAMPLES.length];
    socialSampleIndex += 1;
    if (socialText) { socialText.value = s.text; markInvalid(socialText, false); }
    var topicRadio = document.querySelector('input[name="topic"][value="' + s.topic + '"]');
    if (topicRadio) topicRadio.checked = true;
    var channelRadio = document.querySelector('input[name="channel"][value="' + s.channel + '"]');
    if (channelRadio) channelRadio.checked = true;
    toast('예시 내용을 넣었어요 · ' + TOPICS[s.topic].name + ' · ' + CHANNELS[s.channel].name);
  }

  /* ============================================================
     12. 초기화
     ============================================================ */
  function syncStars() {
    var val = parseInt(checkedValue('rating'), 10) || 5;
    var btns = document.querySelectorAll('.star-btn');
    Array.prototype.forEach.call(btns, function (btn) {
      btn.classList.toggle('is-on', parseInt(btn.getAttribute('data-star'), 10) <= val);
    });
  }

  function updateToneHint() {
    var hint = $('toneHint');
    if (!hint) return;
    var tone = checkedValue('tone') || 'friendly';
    hint.textContent = (TONES[tone] || TONES.friendly).hint;
  }

  function updateRatingHint() {
    var hint = $('ratingHint');
    if (!hint) return;
    var r = parseInt(checkedValue('rating'), 10) || 5;
    if (r <= 2) hint.textContent = '별점 1~2점은 사과 → 원인 → 조치 순서로 차분하게. 환불·쿠폰 같은 보상은 지어내지 않아요.';
    else if (r === 3) hint.textContent = '별점 3점은 아쉬웠던 부분을 개선 약속 중심으로 담아요.';
    else if (r === 4) hint.textContent = '별점 4점은 좋았던 점을 먼저 짚고 개선 약속으로 마무리해요.';
    else hint.textContent = '5점 칭찬 리뷰는 손님이 남긴 디테일을 그대로 살려 구체적으로 써요.';
  }

  function init() {
    resultsEl = $('results');
    storeInput = $('storeName');
    reviewText = $('reviewText');
    socialText = $('socialText');
    generateReviewBtn = $('generateReviewBtn');
    generateSocialBtn = $('generateSocialBtn');
    modalEl = $('proModal');
    modalCard = modalEl ? modalEl.querySelector('.modal-card') : null;

    if (resultsEl) state.emptyMarkup = resultsEl.innerHTML;

    /* 연도 */
    var yearEl = $('year');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    /* 저장된 매장 정보 불러오기 */
    var prefs = loadPrefs();
    if (prefs) {
      if (storeInput && typeof prefs.store === 'string') storeInput.value = prefs.store;
      if (prefs.industry) {
        var indRadio = document.querySelector('input[name="industry"][value="' + prefs.industry + '"]');
        if (indRadio) indRadio.checked = true;
      }
      if (prefs.tone) {
        var toneRadio = document.querySelector('input[name="tone"][value="' + prefs.tone + '"]');
        if (toneRadio) toneRadio.checked = true;
      }
    }

    /* 폼 이벤트 */
    if (storeInput) storeInput.addEventListener('input', savePrefs);
    Array.prototype.forEach.call(document.querySelectorAll('input[name="industry"], input[name="tone"]'), function (radio) {
      radio.addEventListener('change', function () { savePrefs(); updateToneHint(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="rating"]'), function (radio) {
      radio.addEventListener('change', function () { syncStars(); updateRatingHint(); });
    });
    if (reviewText) reviewText.addEventListener('input', function () { markInvalid(reviewText, false); });
    if (socialText) socialText.addEventListener('input', function () { markInvalid(socialText, false); });
    if (reviewText) reviewText.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handleGenerateReview(); }
    });
    if (socialText) socialText.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handleGenerateSocial(); }
    });

    if (generateReviewBtn) generateReviewBtn.addEventListener('click', handleGenerateReview);
    if (generateSocialBtn) generateSocialBtn.addEventListener('click', handleGenerateSocial);

    var fillReview = $('fillReviewSample');
    if (fillReview) fillReview.addEventListener('click', applyReviewSample);
    var fillSocial = $('fillSocialSample');
    if (fillSocial) fillSocial.addEventListener('click', applySocialSample);

    /* 탭 */
    var tabReview = $('tabReview'), tabSocial = $('tabSocial');
    if (tabReview) tabReview.addEventListener('click', function () { selectTab('review'); });
    if (tabSocial) tabSocial.addEventListener('click', function () { selectTab('social'); });
    [tabReview, tabSocial].forEach(function (tab) {
      if (!tab) return;
      tab.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        var next = state.tab === 'review' ? 'social' : 'review';
        selectTab(next);
        var target = next === 'review' ? tabReview : tabSocial;
        if (target) target.focus();
      });
    });

    /* 무료 횟수 표시 */
    updateUsageUI();

    /* 사용 횟수 pill 클릭 → Pro 모달 */
    var pill = $('usagePill');
    if (pill) pill.addEventListener('click', function () {
      if (remaining() <= 0 && !isPro()) openProModal('limit');
      else openProModal('general');
    });

    /* Pro 모달 열기/닫기 */
    Array.prototype.forEach.call(document.querySelectorAll('.js-open-pro'), function (btn) {
      btn.addEventListener('click', function () {
        openProModal(remaining() <= 0 && !isPro() ? 'limit' : 'general');
      });
    });
    if (modalEl) {
      Array.prototype.forEach.call(modalEl.querySelectorAll('[data-close-pro]'), function (node) {
        node.addEventListener('click', closeProModal);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeProModal();
    });

    var emailBtn = $('emailApplyBtn');
    if (emailBtn) emailBtn.addEventListener('click', function () {
      var href = buildApplyMailto();
      toast('메일 앱에 신청 내용을 담았습니다. 그대로 전송해 주세요!');
      window.location.href = href;
    });

    var unlockBtn = $('unlockBtn');
    if (unlockBtn) unlockBtn.addEventListener('click', tryUnlock);

    syncStars();
    updateToneHint();
    updateRatingHint();
    selectTab('review');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
