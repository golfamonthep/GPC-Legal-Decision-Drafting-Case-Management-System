import React, { useState } from 'react';
import { api, statusLabel } from './api';
import { Field, SourceLink } from './components';

const GENERAL_QUICK_SEARCHES = [
  { label: 'มาตรา 77 (1)–(6) (คุณสมบัติ ผบ.ตร.–ผบก.)', q: 'มาตรา 77', kind: 'law' },
  { label: 'มาตรา 78 (อำนาจแต่งตั้งระดับ ผบก. ขึ้นไป)', q: 'มาตรา 78', kind: 'law' },
  { label: 'มาตรา 81 (1) (ก) (คณะกรรมการระดับ ตร.)', q: 'มาตรา 81', kind: 'law' },
  { label: 'มาตรา 82 (1)–(2) (สัดส่วนอาวุโส 100% / 50%)', q: 'ร้อยละห้าสิบ', kind: 'law' },
  { label: 'ข้อ 7 (1) (ข) (วาระประจำปี ผบก. ขึ้นไป)', q: '31 สิงหาคม', kind: 'law' },
  { label: 'มาตรา 87 (การร้องทุกข์ต่อ ก.พ.ค.ตร.)', q: 'มาตรา 87', kind: 'law' },
  { label: 'รธน. ๒๕๖๐ ม.๑๘๖ (ข้อยกเว้นขัดกันแห่งผลประโยชน์)', q: 'มาตรา 186', kind: 'law' },
  { label: 'พ.ร.บ.วิ.ปกครอง ม.๑๓, ๑๖, ๑๘ (ความเป็นกลาง)', q: 'สภาพร้ายแรง', kind: 'law' },
  { label: 'ฐานคิดวิเคราะห์เชิงลึก (แต่งตั้ง ผบ.ตร. · DEEP-APPT-001)', q: 'DEEP-APPT-001', kind: 'precedent' },
  { label: 'ฐานคิดวิเคราะห์เชิงลึก (ผบช. ตรวจสอบภายใน · ยกเว้น ม.๙๐ · CGIA · DEEP-APPT-002)', q: 'DEEP-APPT-002', kind: 'precedent' },
  { label: 'พ.ร.บ.วินัยการเงินการคลังฯ ม.๗๙ / หลักเกณฑ์กระทรวงการคลัง (CGIA)', q: 'วินัยการเงินการคลัง', kind: 'law' },
  { label: 'มาตรา 90 (ขอยกเว้นคุณสมบัติเฉพาะสำหรับตำแหน่ง)', q: 'มาตรา 90', kind: 'law' },
  { label: 'ตัวอย่างโครงสร้างคำวินิจฉัย', q: 'พิเคราะห์แล้วเห็นว่า', kind: 'precedent' },
];

const SUB_GENERAL_QUICK_SEARCHES = [
  { label: 'มาตรา 77 (7)–(10) (คุณสมบัติ รอง ผบก.–สว.)', q: 'มาตรา 77', kind: 'law' },
  { label: 'มาตรา 79, 80 (แต่งตั้งภายในหน่วย รอง ผบก.–สว.)', q: 'มาตรา 79', kind: 'law' },
  { label: 'มาตรา 82 (3) (สัดส่วนอาวุโส 33% ในหน่วย)', q: 'ร้อยละสามสิบสาม', kind: 'law' },
  { label: 'ว ๒๔๕๖ (แนวทางแต่งตั้ง รอง ผบก. - สว.)', q: 'ว ๒๔๕๖', kind: 'law' },
  { label: 'ผนวก ก - ช (แบบฟอร์มแต่งตั้ง)', q: 'ผนวก', kind: 'law' },
  { label: 'ข้อ ๑๑ / ข้อ 21 (ห้ามย้าย ผกก. หน.สถานี)', q: 'หัวหน้าสถานีตำรวจ', kind: 'law' },
  { label: 'ข้อ ๔, ๑๐ (สืบสวนสอบสวนควบปรับระดับ)', q: 'ควบปรับระดับเพิ่มลดได้ในตัวเอง', kind: 'law' },
  { label: 'มาตรา 85 / ข้อ ๑๒ (ผกก. หน.สถานีระดับกลาง)', q: 'สถานีตำรวจระดับกลาง', kind: 'law' },
  { label: 'ตัวอย่างโครงสร้างคำวินิจฉัย', q: 'พิเคราะห์แล้วเห็นว่า', kind: 'precedent' },
];

const DISCIPLINE_APPEAL_QUICK_SEARCHES = [
  { label: 'คำสั่ง ตร. ๕๑๕/๒๕๖๙ (ทั้งหมด)', q: '๕๑๕/๒๕๖๙', kind: 'law' },
  { label: 'ข้อ ๑ ไม่ถูกต้อง / ไม่เหมาะสม', q: 'ไม่ถูกต้อง', kind: 'law' },
  { label: 'ข้อ ๒–๓ วินัยไม่ร้ายแรง/ร้ายแรง (ห้ามส่งกลับ ผบก.)', q: 'ไม่สามารถที่จะส่งเรื่องไปให้ผู้บังคับการ', kind: 'law' },
  { label: 'ข้อ ๖ อำนาจตั้ง กก.สอบสวน (ม.๑๑๙)', q: 'ละเลยไม่ปฏิบัติตามมาตรา ๑๑๙', kind: 'law' },
  { label: 'ข้อ ๑๑–๑๒ คดีอาญา/ป.ป.ช. ไม่ชะลอวินัย', q: 'ไม่เป็นเหตุให้ต้องชะลอ', kind: 'law' },
  { label: 'ข้อ ๑๓ โทษ ม.๘๗ วรรคสี่', q: 'มาตรา ๘๗ วรรคสี่', kind: 'law' },
  { label: 'ข้อ ๑๙ บทเฉพาะกาล ๔๓๖/๒๕๔๘', q: '๔๓๖/๒๕๔๘', kind: 'law' },
  { label: 'พ.ร.บ.ตำรวจ ม.๑๔๑ (อุทธรณ์ ก.พ.ค.ตร.)', q: 'มาตรา 141', kind: 'law' },
  { label: 'พ.ร.บ.ตำรวจ ม.๑๒๖ (รายงานผลวินัย)', q: 'มาตรา 126', kind: 'law' },
  { label: 'กฎ ก.พ.ค.ตร. อุทธรณ์ ๒๕๖๗', q: 'กฎ ก.พ.ค.ตร. ว่าด้วยการอุทธรณ์', kind: 'law' },
];

export default function Knowledge({ knowledge, job, operate, setJob, activeTier = 'general', initialQuery = '' }) {
  const [q, setQ] = useState(initialQuery || '');
  const [kind, setKind] = useState('law');
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(null);
  const [text, setText] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [page, setPage] = useState(1);
  const [comparison, setComparison] = useState(false);

  const isDisciplineTier = activeTier === 'discipline_appeal';
  const isSubGenTier = activeTier === 'sub_general_to_inspector';
  const quickSearches = isDisciplineTier
    ? DISCIPLINE_APPEAL_QUICK_SEARCHES
    : isSubGenTier
      ? SUB_GENERAL_QUICK_SEARCHES
      : GENERAL_QUICK_SEARCHES;

  React.useEffect(() => {
    if (initialQuery) {
      setQ(initialQuery);
      setKind('law');
    }
  }, [initialQuery]);

  const runSearch = (queryValue, kindValue) =>
    operate(async () => {
      const r = await api(`/knowledge/search?q=${encodeURIComponent(queryValue)}&kind=${kindValue}`);
      setResults(r.results);
      setSelected(null);
    });

  const search = () => runSearch(q, kind);

  const choose = (r) => {
    setSelected(r);
    setText(r.text);
    setPage(r.page || r.source_pdf_page || 1);
    setReviewed(false);
    setComparison(false);
  };

  const approve = () =>
    operate(async () => {
      if (!job) throw new Error('บันทึกหรือเปิดงานวิเคราะห์ก่อนเพิ่มแหล่ง');
      if (!reviewed) throw new Error('โปรดเปิดต้นฉบับ ตรวจข้อความและยืนยันก่อน');
      setJob(
        await api(`/jobs/${job.id}/references`, 'POST', {
          version: job.version,
          source_id: selected.id,
          text,
          page: Number(page),
          reviewed,
          comparison,
        }),
      );
      setReviewed(false);
    });

  const approvedIds = new Set((job?.data?.references || []).map((r) => r.id));

  return (
    <>
      <div className="page-title">
        <h2>
          ฐานข้อมูลอ้างอิง (
          {isDisciplineTier
            ? 'โหมดอุทธรณ์ทางวินัย / ออกจากราชการ ก.พ.ค.ตร.'
            : isSubGenTier
              ? 'โหมดระดับ รอง ผบก. ลงมาถึง สว.'
              : 'โหมดระดับ ผบก. ขึ้นไป / นายพล'}
          )
        </h2>
        <span className="muted">
          รุ่น {knowledge?.version} · คลังกฎหมายพร้อมใช้ {knowledge?.chunk_count?.toLocaleString() || 0} มาตรา/ข้อ
        </span>
      </div>
      <p className="muted">
        ครอบคลุมคลังกฎหมายตำรวจทั้ง ๔๐ ฉบับ: คำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙ (มอบอำนาจวินัย ๒๔ พ.ย. ๒๕๖๙), พ.ร.บ.ตำรวจแห่งชาติ พ.ศ. ๒๕๖๕, กฎ ก.พ.ค.ตร. อุทธรณ์/ร้องทุกข์ พ.ศ. ๒๕๖๗, กฎ ก.ตร. แต่งตั้ง พ.ศ. ๒๕๖๗, ว ๒๔๕๖, บัญชีอาวุโส และคำวินิจฉัยตัวอย่าง
      </p>

      <div className="search-row">
        <input
          aria-label="ค้นฐานอ้างอิง"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ชื่อบุคคล เลขมาตรา หรือคำสั่ง (เช่น ๕๑๕/๒๕๖๙, มาตรา 141, มาตรา 126, มาตรา 77, ข้อ 47, ว ๒๔๕๖)"
          onKeyDown={(e) => e.key === 'Enter' && search()}
        />
        <select aria-label="ชนิดแหล่ง" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="law">กฎหมาย ระเบียบ และคำสั่ง ตร. ทั้งหมด (รวม ๕๑๕/๒๕๖๙)</option>
          <option value="seniority">อาวุโสที่ตรวจภาพ</option>
          <option value="appointment">การแต่งตั้ง</option>
          <option value="precedent">คำวินิจฉัยตัวอย่าง</option>
        </select>
        <button onClick={search}>ค้นหา</button>
      </div>

      <div className="phrase-toolbar" aria-label="คำค้นด่วนฐานอ้างอิง">
        {job?.data?.subject_name ? (
          <>
            <button
              type="button"
              className="chip-btn cite-chip"
              onClick={() => {
                setQ(job.data.subject_name);
                setKind('seniority');
                runSearch(job.data.subject_name, 'seniority');
              }}
            >
              ค้นอาวุโส: {job.data.subject_name}
            </button>
            <button
              type="button"
              className="chip-btn cite-chip"
              onClick={() => {
                setQ(job.data.subject_name);
                setKind('appointment');
                runSearch(job.data.subject_name, 'appointment');
              }}
            >
              ค้นการแต่งตั้ง: {job.data.subject_name}
            </button>
          </>
        ) : null}
        {quickSearches.map((item) => (
          <button
            key={item.label}
            type="button"
            className="chip-btn"
            onClick={() => {
              setQ(item.q);
              setKind(item.kind);
              runSearch(item.q, item.kind);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="reference-layout">
        <div>
          <h3>ผลค้นหา {results.length} รายการ</h3>
          {results.length === 0 ? (
            <p className="muted">กรอกคำค้นหรือกดปุ่มคำค้นด่วนด้านบนเพื่อค้นหาตัวบทกฎหมายและหลักเกณฑ์</p>
          ) : (
            results.map((r) => (
              <button
                className={'source-row' + (r.id === selected?.id ? ' selected' : '')}
                key={r.id}
                onClick={() => choose(r)}
              >
                <strong>
                  {r.label}{' '}
                  {approvedIds.has(r.id) ? <span className="status-tag ok">อนุมัติในงานนี้แล้ว</span> : null}
                </strong>
                <span>
                  {r.source_pdf} · หน้า {r.page || r.source_pdf_page || 'รอตรวจ'}
                </span>
                <small>{statusLabel(r.status)}</small>
              </button>
            ))
          )}
        </div>

        <div className="source-inspector">
          {selected ? (
            <>
              <h3>{selected.label}</h3>
              <SourceLink source={selected.source_pdf} page={page} />
              <Field label="หน้า PDF">
                <input type="number" min="1" value={page} onChange={(e) => setPage(e.target.value)} />
              </Field>
              <Field label="ข้อความที่ตรวจเทียบต้นฉบับ">
                <textarea
                  rows="15"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setReviewed(false);
                  }}
                />
              </Field>
              <label className="check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                ตรวจชื่อ ตัวเลข มาตรา/ข้อ และหน้าอ้างอิงจากต้นฉบับแล้ว
              </label>
              {selected.kind === 'seniority' ? (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={comparison}
                    onChange={(e) => setComparison(e.target.checked)}
                  />
                  รายการนี้เป็นบุคคลที่ใช้เปรียบเทียบกับบุคคลของงาน
                </label>
              ) : null}
              <button disabled={!job || !reviewed} onClick={approve}>
                อนุมัติแหล่งให้กับงานนี้
              </button>
              {!job ? (
                <p className="muted">เปิดงานวิเคราะห์ก่อนอนุมัติแหล่ง</p>
              ) : (
                <p className="muted">งานที่เปิด: {job.title}</p>
              )}
            </>
          ) : (
            <>
              <h3>ต้นฉบับในชุดปัจจุบัน</h3>
              {knowledge?.sources.map((s) => (
                <div className="original-row" key={s.filename}>
                  <SourceLink source={s.filename}>{s.filename}</SourceLink>
                  <small>
                    {s.page_count} หน้า · {s.role === 'reference_only' ? 'ตัวอย่างเท่านั้น' : 'แหล่งอ้างอิง'} · SHA{' '}
                    {s.sha256.slice(0, 12)}
                  </small>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </>
  );
}
