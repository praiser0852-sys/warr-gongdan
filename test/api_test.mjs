// 서버 규칙 시험: node test/api_test.mjs (local.mjs가 8787에서 실행 중이어야 함)
const B = 'http://127.0.0.1:8787/api', ADM = { Authorization: 'Bearer admin-test', 'content-type': 'application/json' };
const j = async (p, o = {}) => { const r = await fetch(B + p, { ...o, headers: { 'content-type': 'application/json', ...(o.headers || {}) } }); return [r.status, await r.json()]; };
const post = (p, b, h) => j(p, { method: 'POST', body: JSON.stringify(b), headers: h });
const adv = ms => fetch('http://127.0.0.1:8787/__test/advance?ms=' + ms);
let pass = 0, failN = 0; const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { failN++; console.log('  ✗', m, extra ?? ''); } };
const P = 'player-aaaa-1111', Q = 'player-bbbb-2222';
let [s, t] = await j('/today'); ok(s === 200 && t.map && t.map.id, '오늘의 맵 ' + JSON.stringify(t.map));
// 정상 판
let [s1, r1] = await post('/round/start', { player: P, team: '대한민국', map: t.map.id }); ok(s1 === 200 && r1.round && r1.token, '판 시작 → 판 번호·서명 발급');
await adv(63000);
let [s2, f1] = await post('/round/finish', { round: r1.round, token: r1.token, player: P, score: 120000, pct: 31, shots: 40 }); ok(f1.ok && f1.best === 120000, '정상 점수 반영', f1);
let [s3, f2] = await post('/round/finish', { round: r1.round, token: r1.token, player: P, score: 130000, pct: 31, shots: 40 }); ok(s3 === 409, '같은 판 두 번 제출 거부', f2);
// 더 낮은 점수는 최고 기록을 바꾸지 않음
let [, r2] = await post('/round/start', { player: P, team: '대한민국', map: t.map.id }); await adv(62000);
let [, f3] = await post('/round/finish', { round: r2.round, token: r2.token, player: P, score: 50000, pct: 10, shots: 20 }); ok(f3.ok && f3.best === 120000, '낮은 점수는 최고 기록 유지', f3);
// 조작 시도들
let [, r3] = await post('/round/start', { player: P, team: '대한민국', map: t.map.id });
let [, f4] = await post('/round/finish', { round: r3.round, token: r3.token, player: P, score: 9000, pct: 5, shots: 5 }); ok(f4.status === 'too_fast', '10초도 안 돼 제출 → too_fast', f4);
let [, r4] = await post('/round/start', { player: P, team: '대한민국', map: t.map.id }); await adv(61000);
let [s5, f5] = await post('/round/finish', { round: r4.round, token: r4.token + 'x', player: P, score: 1000, pct: 1, shots: 1 }); ok(s5 === 403, '서명 위조 거부', f5);
let [s6, f6] = await post('/round/finish', { round: r4.round, token: r4.token, player: Q, score: 1000, pct: 1, shots: 1 }); ok(s6 === 403, '남의 판으로 제출 거부', f6);
let [, f7] = await post('/round/finish', { round: r4.round, token: r4.token, player: P, score: 99999999, pct: 100, shots: 200 }); ok(f7.status === 'over_cap', '맵 상한 초과 → over_cap', f7);
let [, r5] = await post('/round/start', { player: P, team: '대한민국', map: t.map.id }); await adv(61000);
let [, f8] = await post('/round/finish', { round: r5.round, token: r5.token, player: P, score: 5000, pct: 2, shots: 0 }); ok(f8.status === 'no_shots', '발사 0회인데 점수 → no_shots', f8);
let [s9, f9] = await post('/round/start', { player: P, team: '대한민국', map: 'semi2-not-today' }); ok(s9 === 409 && f9.today, '다른 맵으로 시작 → map_changed + 오늘 정보', f9.error);
let [s10] = await post('/round/start', { player: 'bad id!', team: '대한민국' }); ok(s10 === 400, '잘못된 기기 ID 거부');
// 다른 팀 기록 + 랭킹 합산
let [, rq] = await post('/round/start', { player: Q, team: '일본', map: t.map.id }); await adv(61000);
await post('/round/finish', { round: rq.round, token: rq.token, player: Q, score: 80000, pct: 20, shots: 30 });
let [, rk] = await j('/rankings'); ok(rk.teams.length === 2 && rk.teams[0].team === '대한민국' && rk.teams[0].score === 120000 && rk.teams[1].score === 80000, '팀 랭킹 = 팀원별 최고 기록 합', JSON.stringify(rk.teams));
let [, tp] = await j('/top'); ok(Array.isArray(tp.top) && tp.top.length === 2 && tp.top[0].score === 120000 && /^[A-Za-z]+#\d{4}$/.test(tp.top[0].name) && !JSON.stringify(tp).includes(P), '고득점 보드 = 자동 이름, 플레이어 ID 비공개', JSON.stringify(tp));
// 관리자: 팩 업로드 → 오늘 일정 지정 → 오늘의 맵이 팩으로
let [sa] = await j('/admin/pack/k_test', { method: 'PUT', body: JSON.stringify({ name: '시험 공단', icon: 'tech', data: { format: 'warr-osm/1', size: [40, 40], features: [] } }) }); ok(sa === 401, '관리 기능은 토큰 없이 거부');
let [sb, pb] = await j('/admin/pack/k_test', { method: 'PUT', headers: ADM, body: JSON.stringify({ name: '시험 공단', icon: 'tech', cap: 300000, data: { format: 'warr-osm/1', name: '시험 공단', size: [40, 40], features: [{ k: 'building', poly: [[5, 5], [20, 5], [20, 20], [5, 20]], h: 12, use: 'office' }] } }) }); ok(sb === 200 && pb.ok, '팩 업로드', pb);
let [sc, pc] = await j('/admin/schedule/' + t.date, { method: 'PUT', headers: ADM, body: JSON.stringify({ map: 'k_test' }) }); ok(sc === 200, '오늘 일정에 팩 지정', pc);
let [, t2] = await j('/today'); ok(t2.map.id === 'k_test' && t2.map.pack && t2.map.name === '시험 공단', '오늘의 맵이 팩으로 바뀜', t2.map);
let [, pk] = await j('/pack/k_test'); ok(pk.data && pk.data.format === 'warr-osm/1', '팩 내려받기');
let [, rv] = await j('/admin/review/' + t.date, { headers: ADM }); ok(rv.rounds.some(x => x.status === 'over_cap'), '관리자 검토 목록에 의심 기록 표시', rv.rounds.map(x => x.status).join(','));
await j('/admin/schedule/' + t.date, { method: 'DELETE', headers: ADM });
// 요청 폭주 제한
let last = 0; for (let i = 0; i < 125; i++) { const r = await fetch(B + '/round/start', { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-ip': '9' }, body: JSON.stringify({ player: 'flood-' + i + '-xxxx', team: '기타' }) }); last = r.status; }
ok(last === 429, '같은 IP에서 10분에 120판 넘게 시작 → 429');
console.log(`\n결과: ${pass} 통과, ${failN} 실패`); process.exit(failN ? 1 : 0);
