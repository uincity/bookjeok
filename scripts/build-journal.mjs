import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(join(root, path), 'utf8');
const escapeHTML = value => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const e = escapeHTML;
const books = vm.runInNewContext(`${read('js/books.js')}\nbooks`);
const records = JSON.parse(read('data/discussions.json'));
const published = records.filter(record => record.status === 'published')
  .sort((a, b) => a.meetingDate.localeCompare(b.meetingDate));

function localPdf(record) {
  const pdf = record.pdf;
  if (pdf?.status !== 'available') return null;
  if (!/^assets\/discussions\/[a-z0-9-]+\.pdf$/.test(pdf.path)) {
    throw new Error(`Invalid PDF path for meeting ${record.meetingNo}`);
  }
  const file = join(root, pdf.path);
  if (!existsSync(file)) throw new Error(`PDF not found: ${pdf.path}`);
  const bytes = readFileSync(file);
  if (bytes.length !== pdf.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== pdf.sha256) {
    throw new Error(`PDF size or hash changed: ${pdf.path}`);
  }
  if (!Number.isInteger(pdf.pageCount) || pdf.pageCount < 1) throw new Error('PDF page count is missing');
  return pdf;
}

function render(record, index) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.slug)) throw new Error('Invalid slug');
  const book = books.find(item => item.no === record.meetingNo);
  if (!book) throw new Error(`No book for meeting ${record.meetingNo}`);
  if (!/^images\/book-\d{2}\.jpg$/.test(book.cover)) throw new Error('Invalid cover path');
  const nextBook = record.nextBookNo == null ? null : books.find(item => item.no === record.nextBookNo);
  if (record.nextBookNo != null && !nextBook) throw new Error(`No next book for meeting ${record.meetingNo}`);
  const pdf = localPdf(record);
  const canonical = `https://uincity.github.io/bookjeok/journal/${record.slug}/index.html`;
  const pageTitle = `${record.editorialTitle} | 북적북적 ${record.meetingNo}번째 대화`;
  const pageDate = record.meetingDate.replaceAll('-', '.');
  const adjacent = [published[index - 1], published[index + 1]].filter(Boolean);

  const questions = record.questions.map((question, position) => {
    if (!/^[a-z0-9-]+$/.test(question.id)) throw new Error(`Invalid question id: ${question.id}`);
    return `<section class="journal-question" id="${question.id}">
      <span class="journal-question-number">QUESTION ${String(position + 1).padStart(2, '0')}</span>
      <h3>${e(question.title)}</h3><p>${e(question.body)}</p>
    </section>`;
  }).join('\n');

  // 번호형 절(1절·2절)과 제목형 섹션(문학 심층 분석 등)을 모두 안전하게 표기합니다.
  const formatSourceSection = section => {
    const numeric = Number(section);
    return Number.isFinite(numeric) ? `${numeric}절` : e(section);
  };
  const hasSources = record.questions.some(q => Array.isArray(q.sourceSections) && q.sourceSections.length);
  const sourceNotes = hasSources ? record.questions.map(question =>
    `<li>${e(question.title)} — ${(question.sourceSections || []).map(formatSourceSection).join('·')}</li>`).join('') : '';
  // 각 기록마다 다른 관점·책 밖 이야기의 참고 절 번호를 동적으로 표기해 회차 간 출처 불일치를 방지합니다.
  const extraSourceParts = [];
  if (Array.isArray(record.differentViewsSourceSections) && record.differentViewsSourceSections.length) {
    extraSourceParts.push(`서로 달랐던 생각은 ${record.differentViewsSourceSections.map(formatSourceSection).join('·')}`);
  }
  if (Array.isArray(record.sideStoriesSourceSections) && record.sideStoriesSourceSections.length) {
    extraSourceParts.push(`책 밖의 이야기는 ${record.sideStoriesSourceSections.map(formatSourceSection).join('·')}`);
  }
  const extraSourceText = extraSourceParts.length ? `<p>그 밖의 ${extraSourceParts.join(', ')}을 참고했습니다.</p>` : '';
  const sourceDetailsMarkup = hasSources
    ? `<details class="source-details"><summary>질문의 기록 출처</summary><ol>${sourceNotes}</ol>${extraSourceText}</details>`
    : '';
  const viewsLead = record.differentViewsLead
    ? `<p class="section-explainer">${e(record.differentViewsLead)}</p>`
    : '';
  const views = record.differentViews.map(view =>
    `<div class="view-card"><span>${e(view.speaker)}</span><p>${e(view.body)}</p></div>`).join('');
  const sideStories = record.sideStories.map(story =>
    `<article><h3>${e(story.title)}</h3><p>${e(story.body)}</p></article>`).join('');
  const tags = record.tags.map(tag => `<span>${e(tag)}</span>`).join('');
  const summary = record.summary.map((line, position) =>
    `<li><span>${String(position + 1).padStart(2, '0')}</span><p>${e(line)}</p></li>`).join('');
  const remaining = record.remainingQuestions.map(question => `<li>${e(question)}</li>`).join('');
  const pdfSection = pdf ? `<div class="journal-pdf-actions">
    <a href="../../${e(pdf.path)}" target="_blank" rel="noopener noreferrer">전체 모임후기 PDF 열기 <span>새 탭 ↗</span></a>
    <a href="../../${e(pdf.path)}" download="${e(pdf.path.split('/').at(-1))}">PDF 다운로드 <span aria-hidden="true">↓</span></a>
  </div><p class="pdf-meta">원본 ${pdf.pageCount}쪽 · ${Math.round(pdf.sizeBytes / 1024)}KB</p>`
    : book.discussionUrl
      ? `<div class="journal-pdf-actions"><a href="${e(book.discussionUrl)}" target="_blank" rel="noopener noreferrer">그날의 독서토론 페이지 열기 <span>새 탭 ↗</span></a></div><p class="pdf-meta">송년 모임은 별도 PDF 대신 참석자 소감과 와인 기록으로 남겼습니다.</p>`
      : '<p class="pdf-unavailable">원본 PDF는 아직 공개되지 않았습니다.</p>';
  // 단일 스케치(sketch)와 복수 스케치 갤러리(sketches)를 모두 지원합니다.
  const sketchItems = Array.isArray(record.sketches) && record.sketches.length
    ? record.sketches
    : (record.sketch ? [record.sketch] : []);
  for (const item of sketchItems) {
    const sketchFile = join(root, item.path);
    if (!existsSync(sketchFile)) throw new Error(`Sketch image not found: ${item.path}`);
  }
  const renderSketchFigure = item => {
    const w = Number.isInteger(item.width) ? item.width : 1448;
    const h = Number.isInteger(item.height) ? item.height : 1086;
    return `<figure class="sketch-figure">
            <div class="sketch-image-wrapper">
              <img src="../../${e(item.path)}" alt="${e(item.alt || '모임 현장 스케치')}" width="${w}" height="${h}" loading="lazy">
            </div>
            ${item.caption ? `<figcaption><span>${e(item.label || `MOMENT · ${pageDate}`)}</span><p>${e(item.caption)}</p></figcaption>` : ''}
          </figure>`;
  };
  const sketchSection = sketchItems.length ? `<section class="sketch-section" aria-labelledby="sketch-title">
          <span class="section-label">SCENE / THAT DAY</span>
          <h2 id="sketch-title">그날의 스케치</h2>
          ${sketchItems.length > 1 ? `<div class="sketch-gallery">${sketchItems.map(renderSketchFigure).join('')}</div>` : renderSketchFigure(sketchItems[0])}
        </section>` : '';
  // 와인 페어링 기록이 있는 송년·특별 모임을 위한 전용 섹션을 렌더링합니다.
  let wineSection = '';
  if (record.wines) {
    const wineImgFile = join(root, record.wines.image.path);
    if (!existsSync(wineImgFile)) throw new Error(`Wine image not found: ${record.wines.image.path}`);
    const w = Number.isInteger(record.wines.image.width) ? record.wines.image.width : 1448;
    const h = Number.isInteger(record.wines.image.height) ? record.wines.image.height : 1086;
    const wineCards = record.wines.items.map((wine, idx) => `<article class="wine-card">
      <span class="wine-card-kicker">WINE ${String(idx + 1).padStart(2, '0')} · ${e(wine.region)}</span>
      <h3>${e(wine.nameKo)}</h3>
      <p class="wine-card-en">${e(wine.nameEn)}</p>
      <dl class="wine-specs">
        <div><dt>생산자</dt><dd>${e(wine.producer)}</dd></div>
        <div><dt>품종</dt><dd>${e(wine.grapes)}</dd></div>
      </dl>
      <div class="wine-block"><strong>와인에 담긴 이야기</strong><p>${e(wine.story)}</p></div>
      <div class="wine-block"><strong>테이스팅 노트</strong><p>${e(wine.tasting)}</p></div>
      <div class="wine-block"><strong>어울리는 음식</strong><p>${e(wine.pairing)}</p></div>
    </article>`).join('');
    wineSection = `<section class="wine-section" aria-labelledby="wine-title">
          <span class="section-label">WINE &amp; TABLE / YEAR-END PAIRING</span>
          <h2 id="wine-title">그날 함께한 와인</h2>
          <p class="section-explainer">${e(record.wines.intro)}</p>
          <figure class="wine-hero-figure">
            <img src="../../${e(record.wines.image.path)}" alt="${e(record.wines.image.alt)}" width="${w}" height="${h}" loading="lazy">
            ${record.wines.image.caption ? `<figcaption><span>${e(record.wines.image.label || `PAIRING · ${pageDate}`)}</span><p>${e(record.wines.image.caption)}</p></figcaption>` : ''}
          </figure>
          <div class="wine-grid">${wineCards}</div>
        </section>`;
  }
  // 다음 책이 확정된 경우 도서·일시·장소·네이버지도 바로가기를 연결하고, 미정이면 준비 안내를 표시합니다.
  const nextMetaParts = nextBook ? [
    e(nextBook.author),
    `${e(nextBook.date)}${nextBook.time ? ` ${e(nextBook.time)}` : ''}${nextBook.upcoming ? ' 예정' : ''}`,
    nextBook.place ? e(nextBook.place) : '',
    nextBook.host && nextBook.host !== '미정' ? `진행 ${e(nextBook.host)}` : ''
  ].filter(Boolean).join(' · ') : '';
  const nextActions = nextBook ? `<div class="next-book-actions">${nextBook.mapUrl ? `<a href="${e(nextBook.mapUrl)}" target="_blank" rel="noopener noreferrer">네이버지도 바로가기 <span aria-hidden="true">↗</span></a>` : ''}<a href="../../index.html?book=${nextBook.no}">다음 책 살펴보기 <span aria-hidden="true">↗</span></a></div>` : '';
  const nextSection = nextBook
    ? `<section class="next-section" aria-labelledby="next-title"><span class="section-label">06 / THE NEXT BOOK</span><h2 id="next-title">다음 책으로 이어지는 대화</h2><p>${e(record.nextBookTransition)}</p><div class="next-book-row"><div><strong>${e(nextBook.title)}</strong><span>${nextMetaParts}</span></div>${nextActions}</div></section>`
    : record.nextBookTransition
      ? `<section class="next-section" aria-labelledby="next-title"><span class="section-label">06 / THE NEXT BOOK</span><h2 id="next-title">다음 장을 고르는 시간</h2><p>${e(record.nextBookTransition)}</p><div class="next-book-row"><div><strong>다음 모임 도서 · 일정 미정</strong><span>새 책과 일정이 정해지면 메인 페이지에서 안내합니다.</span></div><a href="../../index.html#upcoming">다음 모임 안내 보기 <span aria-hidden="true">↗</span></a></div></section>`
      : '';
  const pdfSectionNumber = nextSection ? '07' : '06';
  const adjacentLinks = adjacent.length ? `<nav class="journal-adjacent" aria-label="다른 대화 기록">${adjacent.map(other =>
    `<a href="../${e(other.slug)}/index.html">${e(other.meetingNo)}번째 대화 · ${e(other.editorialTitle)} →</a>`).join('')}</nav>` : '';

  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f4f1e9">
  <title>${e(pageTitle)}</title>
  <meta name="description" content="${e(record.intro)}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="article">
  <meta property="og:title" content="${e(pageTitle)}">
  <meta property="og:description" content="${e(record.intro)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="https://uincity.github.io/bookjeok/${e(book.cover)}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Gowun+Batang:wght@400;700&family=IBM+Plex+Mono:wght@400;500;600&family=Noto+Sans+KR:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../../css/style.css">
  <link rel="stylesheet" href="../../css/journal.css">
</head>
<body>
  <header class="journal-site-header"><a class="brand" href="../../index.html"><span class="brand-symbol" aria-hidden="true">✳</span><span>북적북적<span class="brand-period">.</span></span></a><a href="../../index.html#journal">모든 대화 기록 <span aria-hidden="true">↗</span></a></header>
  <main>
    <article>
      <header class="journal-hero">
        <nav class="breadcrumbs" aria-label="현재 위치"><a href="../../index.html">북적북적</a><span aria-hidden="true">/</span><a href="../../index.html#journal">대화 기록</a><span aria-hidden="true">/</span><span>${record.meetingNo}번째 모임</span></nav>
        <div class="journal-hero-grid"><div class="journal-hero-copy"><span class="section-label">VOL. ${String(record.meetingNo).padStart(2, '0')} / READING CONVERSATION</span>
          <h1>${e(record.editorialTitle)}</h1><p class="journal-lead">${e(record.intro)}</p>
          <div class="journal-hero-meta"><span><time datetime="${e(record.meetingDate)}">${e(pageDate)}</time></span>${record.durationMinutes > 0 ? `<span>${record.durationMinutes}분의 대화</span>` : ''}<span>진행 ${e(book.host)}</span></div>
          <div class="journal-tags" aria-label="대화 주제">${tags}</div>
        </div><div class="journal-hero-cover"><img src="../../${e(book.cover)}" alt="${e(book.title)} 책 표지" width="500" height="741"><span>THE BOOK WE SHARED · NO. ${String(book.no).padStart(2, '0')}</span></div></div>
      </header>
      <div class="journal-body">
        <section class="summary-section" aria-labelledby="summary-title"><span class="section-label">01 / THE CONVERSATION</span><h2 id="summary-title">그날의 대화, 세 줄로</h2><ol>${summary}</ol></section>
        ${sketchSection}
        <section class="questions-section" aria-labelledby="questions-title"><span class="section-label">02 / QUESTIONS WE SHARED</span><h2 id="questions-title">함께 나눈 질문</h2><p class="section-explainer">대화의 주제를 읽기 편하도록 질문형으로 정리했습니다.</p>${questions}
          ${sourceDetailsMarkup}
        </section>
        <section class="views-section" aria-labelledby="views-title"><span class="section-label">03 / TWO WAYS OF READING</span><h2 id="views-title">서로 달랐던 생각</h2>${viewsLead}<div class="view-grid">${views}</div><p>${e(record.differentViewsClosing)}</p></section>
        <section class="side-section" aria-labelledby="side-title"><span class="section-label">04 / BEYOND THE BOOK</span><h2 id="side-title">책 밖으로 이어진 이야기</h2><div class="side-grid">${sideStories}</div></section>
        ${wineSection}
        <section class="remaining-section" aria-labelledby="remaining-title"><span class="section-label">05 / QUESTIONS TO CARRY</span><h2 id="remaining-title">모임 뒤에 남은 질문</h2><p class="section-explainer">그날의 대화에서 이어 생각해 볼 질문입니다.</p><ul>${remaining}</ul></section>
        ${nextSection}
        <section class="pdf-section" aria-labelledby="pdf-title"><span class="section-label">${pdfSectionNumber} / THE ORIGINAL RECORD</span><h2 id="pdf-title">전체 기록</h2><p>대화의 자세한 흐름은 원본 모임후기에서 확인할 수 있습니다.</p>${pdfSection}<p class="editorial-note">${e(record.editorialNote)}</p></section>
        ${adjacentLinks}
      </div>
    </article>
  </main>
  <footer class="journal-footer"><a class="brand" href="../../index.html"><span class="brand-symbol" aria-hidden="true">✳</span><span>북적북적<span class="brand-period">.</span></span></a><a href="../../index.html#journal">대화 기록으로 돌아가기 ↑</a></footer>
</body>
</html>
`;
}

for (const [index, record] of published.entries()) {
  const directory = join(root, 'journal', record.slug);
  mkdirSync(directory, { recursive: true });
  const output = join(directory, 'index.html');
  writeFileSync(output, render(record, index), 'utf8');
  console.log(`Built ${output}`);
}
