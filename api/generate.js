/* ==========================================================================
   가게말 — AI 문구 생성 엔드포인트 (OpenAI 호환 Chat Completions)
   --------------------------------------------------------------------------
   · 위치: app/api/generate.js  (Vercel Node 서버리스 함수 형식: export default (req, res))
   · 필요한 환경변수
       OPENAI_API_KEY   (필수)  서버에만 두세요. 브라우저에 노출되지 않습니다.
       OPENAI_BASE_URL  (선택)  기본값 https://api.openai.com/v1
                                OpenAI 호환 API면 모두 사용 가능 (Azure OpenAI, OpenRouter, Groq, Together 등)
       OPENAI_MODEL     (선택)  기본값 gpt-4o-mini
   · 호출 방법: POST /api/generate  (Content-Type: application/json)
       {
         "mode": "review", "store": "마음커피 연남점", "industry": "cafe",
         "tone": "friendly", "rating": 5, "review": "손님 리뷰 원문"
       }
       또는
       {
         "mode": "social", "store": "마음커피 연남점", "industry": "cafe",
         "tone": "friendly", "topic": "newmenu", "channel": "instagram",
         "content": "알리고 싶은 내용"
       }
   · 응답
       review: { "ok": true, "data": { "versions": [ { "label": "...", "text": "..." } x3 ] } }
       social: { "ok": true, "data": { "body": "...", "hashtags": ["#...", ...] } }
       실패:   { "ok": false, "error": { "code": "...", "message": "..." } }
   ========================================================================== */
'use strict';

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const REQUEST_TIMEOUT_MS = 25000;
const MAX_BODY_BYTES = 20000;

const INDUSTRIES = {
  cafe: '카페',
  restaurant: '음식점',
  salon: '미용실',
  nail_pilates: '네일·필라테스',
  other: '기타 매장'
};
const TONES = {
  friendly: '친근한 정중체 (해요체: ~에요/~어요, 따뜻한 어휘, 이모지 0~1개. 별점 3점 이하면 이모지 없음)',
  plain: '담백한 정중체 (~습니다체, 차분하고 간결, 이모지 없음)',
  formal: '격식체 (~드립니다/~바랍니다, 격식 어휘, 이모지 없음)'
};
const TOPICS = {
  newmenu: '신메뉴·새 시술 소개',
  hours: '휴무·영업시간 안내',
  event: '이벤트·프로모션 안내',
  daily: '매장 일상·비하인드'
};
const CHANNELS = {
  instagram: '인스타그램 피드',
  threads: '스레드 (짧은 글)',
  notice: '매장 공지 (문자·카톡 공지용 짧은 형식)'
};
const ROLES = {
  cafe: '사장',
  restaurant: '사장',
  salon: '원장',
  nail_pilates: '원장',
  other: '대표'
};

const REVIEW_LABELS = ['따뜻한 공감형', '깔끔한 기본형', '재방문 유도·컴플레인 방어형'];

const SHARED_RULES = [
  '너는 한국 소상공인 매장의 리뷰 답글과 SNS 문구를 쓰는 15년 차 카피라이터다.',
  '반드시 지킬 원칙:',
  '1. 한국어 존댓말로만 쓴다. 입력에 없는 가격·메뉴·영업시간·혜택·효과·수치를 절대 지어내지 않는다.',
  '2. 보상(환불·쿠폰·재제공·서비스)은 절대 약속하지 않는다. 필요하면 "확인 후 안내드리겠습니다"까지만 쓴다.',
  '3. 변명, 배달기사·손님·시스템 탓, 반어법, 고소·신고 언급을 쓰지 않는다.',
  '4. "최고, 제일, 100%, 완벽, 유일" 같은 최상급·과장 표현과 의료·치료·효과 보장 표현을 쓰지 않는다.',
  '5. 개인정보(실명, 전화번호, 주소, 주문번호, 닉네임)를 쓰지 않는다.',
  '6. 해설·주석 없이 복사해서 바로 붙여넣을 수 있는 완성형 문장만 쓴다.'
].join('\n');

const REVIEW_SYSTEM_PROMPT = [
  SHARED_RULES,
  '',
  '리뷰 답글 규칙:',
  '- 서명은 반드시 "— {매장명} {호칭} 드림" 형식으로 끝낸다. (호칭: 카페·음식점=사장, 미용실·네일·필라테스=원장, 기타=대표)',
  '- 별점 5점: 손님이 남긴 디테일 1개 이상을 그대로 살려 구체적으로 칭찬 감사. 3~4문장.',
  '- 별점 4점: 좋았던 점 감사 → 아쉬웠던 부분은 개선 약속 → 재방문 초대. 3~4문장.',
  '- 별점 3점: 아쉬움에 대한 공감·사과 → 개선 약속 → 재방문 초대. 3~4문장.',
  '- 별점 1~2점: 반드시 "사과 → 원인 인정 → 재발 방지 조치 → 정중한 마무리" 순서. 변명 금지. 4~5문장. 손님이 언급한 문제 유형(배달·포장, 맛·양·온도, 이물·위생, 대기·응대, 예약·시술, 가격 등)에 맞는 원인과 조치를 쓴다. 보상 금액·환불·쿠폰은 절대 쓰지 않는다.',
  '- 세 버전은 서로 다른 문장으로 쓴다:',
  '  · 따뜻한 공감형: 진심 어린 공감과 감사 중심',
  '  · 깔끔한 기본형: 짧고 담백하게 핵심만',
  '  · 재방문 유도·컴플레인 방어형: 별점 4~5점이면 단골 재방문을 부르는 마무리, 별점 1~3점이면 "사과 → 원인 → 조치 → 재방문 안내"로 가장 견고하게 방어',
  '- 응답은 JSON 객체 하나만 출력한다:',
  '  {"versions":[{"label":"따뜻한 공감형","text":"..."},{"label":"깔끔한 기본형","text":"..."},{"label":"재방문 유도·컴플레인 방어형","text":"..."}]}'
].join('\n');

const SOCIAL_SYSTEM_PROMPT = [
  SHARED_RULES,
  '- 입력으로 받은 store, industry, tone, topic, channel, content에 담긴 사실만 사용한다. 가격·기간·혜택·메뉴·효과를 새로 만들지 않는다.',
  '- content의 핵심 내용을 살려 "첫 줄 후킹 → 본문 → 안내·행동 유도 → 마무리" 순서로 자연스럽게 다듬는다.',
  '- channel 규칙:',
  '  · instagram: 5~8줄, 문단 사이 줄바꿈 포함, 말투에 맞는 이모지 0~3개, 행동 유도 문구 1줄 포함',
  '  · threads: 3~5줄로 짧게, 대화형 질문 1개 포함, 이모지 0~1개',
  '  · notice: "[신메뉴 안내] / [휴무 안내] / [영업시간 안내] / [이벤트 안내] / [매장 소식]" 중 알맞은 제목으로 시작하는 짧은 매장 공지, 끝에 "— {매장명} 드림"',
  '- hashtags: instagram 5~8개, threads 1~2개, notice 2~3개. 매장명·지역(매장명에서 알 수 있으면)·업종·주제·핵심 키워드를 조합하고, "#"으로 시작하며 공백 없이 쓴다.',
  '- 응답은 JSON 객체 하나만 출력한다:',
  '  {"body":"...","hashtags":["#...","#..."]}'
].join('\n');

/* ----- 작은 유틸 ----- */
function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function fail(res, status, code, message) {
  send(res, status, { ok: false, error: { code, message } });
}

function cleanString(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function escapeXmlText(s) {
  return s.replace(/[<>]/g, '');
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') {
    try { return Promise.resolve(JSON.parse(req.body || '{}')); } catch (e) { return Promise.reject(new Error('bad-json')); }
  }
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('too-large'));
        try { req.destroy(); } catch (e) { /* noop */ }
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (e) { reject(new Error('bad-json')); }
    });
    req.on('error', () => reject(new Error('read-error')));
  });
}

/* ----- 아주 가벼운 요청 제한 (서버리스 인스턴스 단위, 최선 노력) ----- */
const rateBuckets = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 40;

function rateLimited(req) {
  const xff = req.headers && (req.headers['x-forwarded-for'] || req.headers['X-Forwarded-For']);
  const ip = (Array.isArray(xff) ? xff[0] : String(xff || '')).split(',')[0].trim() || 'local';
  const now = Date.now();
  const bucket = (rateBuckets.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (bucket.length >= RATE_MAX) {
    rateBuckets.set(ip, bucket);
    return true;
  }
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  if (rateBuckets.size > 2000) {
    const firstKey = rateBuckets.keys().next().value;
    rateBuckets.delete(firstKey);
  }
  return false;
}

/* ----- 입력 검증 ----- */
function validatePayload(body) {
  if (!body || typeof body !== 'object') return { error: '요청 본문이 비어 있습니다.' };
  const mode = body.mode;
  if (mode !== 'review' && mode !== 'social') return { error: 'mode는 review 또는 social이어야 합니다.' };

  const store = escapeXmlText(cleanString(body.store, 24)) || '저희 매장';
  const industry = INDUSTRIES[body.industry] ? body.industry : 'cafe';
  const tone = TONES[body.tone] ? body.tone : 'friendly';

  if (mode === 'review') {
    const rating = parseInt(body.rating, 10);
    if (!(rating >= 1 && rating <= 5)) return { error: 'rating은 1~5 사이의 정수여야 합니다.' };
    const review = escapeXmlText(String(body.review == null ? '' : body.review).replace(/\s+/g, ' ').trim().slice(0, 500));
    if (review.length < 2) return { error: 'review 내용이 비어 있습니다.' };
    return { value: { mode, store, industry, tone, rating, review } };
  }

  const topic = TOPICS[body.topic] ? body.topic : 'newmenu';
  const channel = CHANNELS[body.channel] ? body.channel : 'instagram';
  const content = escapeXmlText(String(body.content == null ? '' : body.content).replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, 500));
  if (content.length < 2) return { error: 'content 내용이 비어 있습니다.' };
  return { value: { mode, store, industry, tone, topic, channel, content } };
}

/* ----- 프롬프트 ----- */
function buildMessages(v) {
  if (v.mode === 'review') {
    const user = {
      매장명: v.store,
      서명호칭: ROLES[v.industry] || '대표',
      업종: INDUSTRIES[v.industry],
      말투: TONES[v.tone],
      별점: v.rating + '점 (5점 만점)',
      손님리뷰: v.review
    };
    return [
      { role: 'system', content: REVIEW_SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(user, null, 2) + '\n\n위 리뷰에 대한 답글 3가지 버전을 JSON으로 써 주세요.' }
    ];
  }
  const user = {
    매장명: v.store,
    업종: INDUSTRIES[v.industry],
    말투: TONES[v.tone],
    주제: TOPICS[v.topic],
    채널: CHANNELS[v.channel],
    핵심내용: v.content
  };
  return [
    { role: 'system', content: SOCIAL_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(user, null, 2) + '\n\n위 내용으로 채널에 맞는 문구와 해시태그를 JSON으로 써 주세요.' }
  ];
}

/* ----- 응답 정리 ----- */
function parseModelJson(content) {
  let text = String(content || '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(text); } catch (e) { /* fall through */ }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch (e) { /* noop */ }
  }
  return null;
}

function normalizeReviewResult(v, parsed) {
  if (!parsed || !Array.isArray(parsed.versions)) return null;
  const items = parsed.versions
    .map((item, i) => {
      const text = typeof item === 'string' ? item : (item && typeof item.text === 'string' ? item.text : '');
      return { label: REVIEW_LABELS[i] || ('버전 ' + (i + 1)), text: String(text || '').trim().slice(0, 1500) };
    });
  if (items.length !== 3 || items.some((x) => x.text.length < 10)) return null;
  return { versions: items };
}

function sanitizeHashtags(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach((raw) => {
    const t = String(raw == null ? '' : raw).replace(/[#\s]/g, '').replace(/[^\uAC00-\uD7A3a-zA-Z0-9]/g, '').slice(0, 14);
    if (!t) return;
    const tag = '#' + t;
    if (out.indexOf(tag) === -1) out.push(tag);
  });
  return out.slice(0, 8);
}

function normalizeSocialResult(parsed) {
  if (!parsed || typeof parsed.body !== 'string') return null;
  const body = parsed.body.trim().slice(0, 2000);
  if (body.length < 10) return null;
  const hashtags = sanitizeHashtags(parsed.hashtags);
  if (!hashtags.length) return null;
  return { body, hashtags };
}

/* ----- OpenAI 호환 Chat Completions 호출 ----- */
async function callChatCompletion({ systemPrompt, messages, apiKey, baseUrl, model, maxTokens }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(baseUrl.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + apiKey
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages
      }),
      signal: controller.signal
    });
    const raw = await response.text();
    if (!response.ok) {
      const err = new Error('upstream_error');
      err.status = response.status;
      err.detail = raw.slice(0, 500);
      throw err;
    }
    let json;
    try { json = JSON.parse(raw); } catch (e) { throw new Error('upstream_invalid_json'); }
    const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    return String(content || '');
  } finally {
    clearTimeout(timer);
  }
}

/* ----- 핸들러 ----- */
module.exports = async function handler(req, res) {
  if (req.method && req.method !== 'POST') {
    res.setHeader && res.setHeader('Allow', 'POST');
    return fail(res, 405, 'method_not_allowed', 'POST 요청만 지원합니다.');
  }

  if (rateLimited(req)) {
    return fail(res, 429, 'rate_limited', '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.');
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return fail(res, 503, 'ai_not_configured', 'AI 문구 모드가 설정되지 않았습니다. 기본 엔진을 사용해 주세요.');
  }
  const baseUrl = process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL;
  const model = process.env.OPENAI_MODEL || DEFAULT_MODEL;

  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    const msg = e.message === 'too-large' ? '요청이 너무 큽니다.' : '요청 본문을 읽을 수 없습니다.';
    return fail(res, 400, 'bad_request', msg);
  }

  const checked = validatePayload(body);
  if (checked.error) return fail(res, 400, 'invalid_input', checked.error);
  const v = checked.value;

  try {
    const messages = buildMessages(v);
    const content = await callChatCompletion({
      messages,
      apiKey,
      baseUrl,
      model,
      maxTokens: v.mode === 'review' ? 900 : 700
    });
    const parsed = parseModelJson(content);

    if (v.mode === 'review') {
      const result = normalizeReviewResult(v, parsed);
      if (!result) return fail(res, 502, 'invalid_ai_output', 'AI 응답을 해석하지 못했습니다. 기본 엔진으로 다시 시도해 주세요.');
      return send(res, 200, { ok: true, data: result, model });
    }

    const result = normalizeSocialResult(parsed);
    if (!result) return fail(res, 502, 'invalid_ai_output', 'AI 응답을 해석하지 못했습니다. 기본 엔진으로 다시 시도해 주세요.');
    return send(res, 200, { ok: true, data: result, model });
  } catch (err) {
    const status = err && err.status === 429 ? 429 : (err && err.status && err.status >= 500 ? 502 : 502);
    const code = (err && err.message === 'upstream_error') ? 'upstream_error' : (err && err.message === 'upstream_invalid_json' ? 'upstream_invalid_json' : 'ai_request_failed');
    return fail(res, status, code, 'AI 요청에 실패했습니다. 기본 엔진으로 다시 시도해 주세요.');
  }
};

module.exports.config = { maxDuration: 30 };
module.exports.default = module.exports;
module.exports.__test = { validatePayload, buildMessages, parseModelJson, normalizeReviewResult, normalizeSocialResult, sanitizeHashtags };
