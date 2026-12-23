import argparse
import json
import os
from pathlib import Path
from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation


def build_workbook(keys_path: Path, out_path: Path, app_version: str, portal_url: str) -> None:
    raw = keys_path.read_text(encoding="utf-8-sig")
    data = json.loads(raw)
    records = data.get("keys") or []
    if not records:
        raise ValueError(f"No keys found in {keys_path}")

    wb = Workbook()
    ws = wb.active
    ws.title = "ทะเบียนรหัสสิทธิ์ 10 นิติกร"
    ws.views.sheetView[0].showGridLines = True

    # Palette (Official Thai Police Crimson + Executive Slate)
    CRIMSON = "7B1120"
    CRIMSON_LIGHT = "FDF2F4"
    NAVY_HEADER = "1E293B"
    SLATE_BG = "F8FAFC"
    SEAT_BG = "F1F5F9"
    KEY_BG = "FFFBEB"
    BORDER_COLOR = "CBD5E1"
    BORDER_DARK = "94A3B8"

    thin = Side(border_style="thin", color=BORDER_COLOR)
    med_crimson = Side(border_style="medium", color=CRIMSON)
    med_dark = Side(border_style="thin", color=BORDER_DARK)

    cell_border = Border(left=thin, right=thin, top=thin, bottom=thin)
    header_border = Border(left=med_dark, right=med_dark, top=med_crimson, bottom=med_crimson)
    kpi_border = Border(left=thin, right=thin, top=thin, bottom=med_dark)

    # 1. Title Banner (Row 1)
    ws.merge_cells("A1:I1")
    ws["A1"] = f"ทะเบียนควบคุมรหัส Access Key ประจำตัวนิติกร ({len(records)} สิทธิ์) — ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (v{app_version})"
    ws["A1"].font = Font(name="Tahoma", size=14, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill("solid", fgColor=CRIMSON)
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[1].height = 36

    # 2. Subtitle Banner (Row 2)
    ws.merge_cells("A2:I2")
    ws["A2"] = (
        f"เอกสารลับเฉพาะผู้ดูแลระบบ · กรอกรหัสครั้งเดียวตอนติดตั้ง GPC-Drafter-Setup-v{app_version}.exe "
        f"(ออฟไลน์ 100%) · เว็บปลายทาง: {portal_url}"
    )
    ws["A2"].font = Font(name="Tahoma", size=10, italic=True, color=CRIMSON)
    ws["A2"].fill = PatternFill("solid", fgColor=CRIMSON_LIGHT)
    ws["A2"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[2].height = 24

    first_row = 6
    last_row = first_row + len(records) - 1

    # 3. Live KPI Summary Bar (Row 3)
    ws.row_dimensions[3].height = 28
    ws.merge_cells("A3:B3")
    ws["A3"] = "สิทธิ์ทั้งหมด:"
    ws["A3"].font = Font(name="Tahoma", size=10, bold=True, color="334155")
    ws["A3"].fill = PatternFill("solid", fgColor=SLATE_BG)
    ws["A3"].alignment = Alignment(horizontal="right", vertical="center")

    ws["C3"] = f'=COUNTA(B{first_row}:B{last_row})'
    ws["C3"].number_format = '0" สิทธิ์"'
    ws["C3"].font = Font(name="Tahoma", size=11, bold=True, color="0F172A")
    ws["C3"].fill = PatternFill("solid", fgColor="FFFFFF")
    ws["C3"].alignment = Alignment(horizontal="center", vertical="center")

    ws["D3"] = '="ใช้งานอยู่: " & COUNTIF(H' + str(first_row) + ':H' + str(last_row) + ',"ใช้งานอยู่") & " สิทธิ์"'
    ws["D3"].font = Font(name="Tahoma", size=10.5, bold=True, color="166534")
    ws["D3"].fill = PatternFill("solid", fgColor="DCFCE7")
    ws["D3"].alignment = Alignment(horizontal="center", vertical="center")

    ws.merge_cells("E3:F3")
    ws["E3"] = '="ว่าง / รอมอบ: " & COUNTIF(H' + str(first_row) + ':H' + str(last_row) + ',"ว่าง / รอมอบ") & " สิทธิ์"'
    ws["E3"].font = Font(name="Tahoma", size=10.5, bold=True, color="92400E")
    ws["E3"].fill = PatternFill("solid", fgColor="FEF3C7")
    ws["E3"].alignment = Alignment(horizontal="center", vertical="center")

    ws.merge_cells("G3:I3")
    ws["G3"] = '="ระงับสิทธิ์แล้ว: " & COUNTIF(H' + str(first_row) + ':H' + str(last_row) + ',"ระงับสิทธิ์แล้ว") & " สิทธิ์"'
    ws["G3"].font = Font(name="Tahoma", size=10.5, bold=True, color="991B1B")
    ws["G3"].fill = PatternFill("solid", fgColor="FEE2E2")
    ws["G3"].alignment = Alignment(horizontal="center", vertical="center")

    for col_idx in range(1, 10):
        ws.cell(row=3, column=col_idx).border = kpi_border

    # Row 4 spacer
    ws.row_dimensions[4].height = 8

    # 4. Table Header (Row 5)
    headers = [
        ("ลำดับ", 7),
        ("รหัสสิทธิ์\n(Seat ID)", 14),
        ("รหัส Access Key\n(สำหรับกรอกตอนติดตั้ง)", 26),
        ("ยศ – ชื่อ – สกุล นิติกร\n(กรอกข้อมูล)", 28),
        ("ตำแหน่ง / กลุ่มงาน\n(กรอกข้อมูล)", 23),
        ("ชื่อเครื่อง / เลขครุภัณฑ์\n(กรอกข้อมูล)", 20),
        ("วันที่มอบรหัส\n(วว/ดด/ปปปป)", 15),
        ("สถานะสิทธิ์\n(เลือกจากรายการ)", 18),
        ("หมายเหตุ\n(กรอกข้อมูล)", 24),
    ]
    ws.row_dimensions[5].height = 34
    for idx, (label, width) in enumerate(headers, start=1):
        c = ws.cell(row=5, column=idx, value=label)
        c.font = Font(name="Tahoma", size=10.5, bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY_HEADER)
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = header_border
        ws.column_dimensions[get_column_letter(idx)].width = width

    # 5. Populate 10 Officer Seat Rows
    for idx, rec in enumerate(records, start=1):
        r = first_row + idx - 1
        ws.row_dimensions[r].height = 29

        c_num = ws.cell(row=r, column=1, value=idx)
        c_num.font = Font(name="Tahoma", size=11, bold=True, color="475569")
        c_num.fill = PatternFill("solid", fgColor=SLATE_BG)
        c_num.alignment = Alignment(horizontal="center", vertical="center")

        c_seat = ws.cell(row=r, column=2, value=str(rec["keyId"]))
        c_seat.font = Font(name="Consolas", size=11, bold=True, color="0F172A")
        c_seat.fill = PatternFill("solid", fgColor=SEAT_BG)
        c_seat.alignment = Alignment(horizontal="center", vertical="center")

        c_key = ws.cell(row=r, column=3, value=str(rec["accessKey"]))
        c_key.font = Font(name="Consolas", size=12, bold=True, color=CRIMSON)
        c_key.fill = PatternFill("solid", fgColor=KEY_BG)
        c_key.alignment = Alignment(horizontal="center", vertical="center")

        # Editable officer entry cells (D, E, F, G, I)
        for col_i in (4, 5, 6, 7, 9):
            ec = ws.cell(row=r, column=col_i, value="")
            ec.font = Font(name="Tahoma", size=11, color="0F172A")
            ec.fill = PatternFill("solid", fgColor="FFFFFF")
            ec.alignment = Alignment(
                horizontal="center" if col_i == 7 else "left",
                vertical="center",
                wrap_text=True,
            )
            if col_i == 7:
                ec.number_format = "dd/mm/yyyy"

        # Status dropdown cell (H)
        c_st = ws.cell(row=r, column=8, value="ว่าง / รอมอบ")
        c_st.font = Font(name="Tahoma", size=10.5, bold=True, color="92400E")
        c_st.alignment = Alignment(horizontal="center", vertical="center")

        for col_i in range(1, 10):
            ws.cell(row=r, column=col_i).border = cell_border

    # Dropdown DataValidation on Status Column (H6:H15)
    dv = DataValidation(
        type="list",
        formula1='"ว่าง / รอมอบ,ใช้งานอยู่,ระงับสิทธิ์แล้ว"',
        allow_blank=False,
    )
    dv.promptTitle = "เลือกสถานะสิทธิ์"
    dv.prompt = "เลือก: ว่าง / รอมอบ, ใช้งานอยู่ หรือ ระงับสิทธิ์แล้ว"
    dv.errorTitle = "ค่าสถานะไม่ถูกต้อง"
    dv.error = "กรุณาเลือกจากรายการในช่องเท่านั้น"
    ws.add_data_validation(dv)
    dv.add(f"H{first_row}:H{last_row}")

    # Conditional Formatting for Status Column (H6:H15)
    status_range = f"H{first_row}:H{last_row}"
    ws.conditional_formatting.add(
        status_range,
        CellIsRule(
            operator="equal",
            formula=['"ใช้งานอยู่"'],
            fill=PatternFill("solid", fgColor="DCFCE7"),
            font=Font(name="Tahoma", size=10.5, bold=True, color="166534"),
        ),
    )
    ws.conditional_formatting.add(
        status_range,
        CellIsRule(
            operator="equal",
            formula=['"ว่าง / รอมอบ"'],
            fill=PatternFill("solid", fgColor="FEF3C7"),
            font=Font(name="Tahoma", size=10.5, bold=True, color="92400E"),
        ),
    )
    ws.conditional_formatting.add(
        status_range,
        CellIsRule(
            operator="equal",
            formula=['"ระงับสิทธิ์แล้ว"'],
            fill=PatternFill("solid", fgColor="FEE2E2"),
            font=Font(name="Tahoma", size=10.5, bold=True, color="991B1B"),
        ),
    )

    # 6. Auto-Generated REVOKED_ACCESS_KEYS Helper Box (Row last_row + 2)
    rev_row = last_row + 2
    ws.row_dimensions[rev_row - 1].height = 10
    ws.row_dimensions[rev_row].height = 30

    ws.merge_cells(start_row=rev_row, start_column=1, end_row=rev_row, end_column=3)
    lbl = ws.cell(
        row=rev_row,
        column=1,
        value="ค่า REVOKED_ACCESS_KEYS อัตโนมัติ (คัดลอกไปวางใน Vercel เมื่อต้องการระงับสิทธิ์):",
    )
    lbl.font = Font(name="Tahoma", size=9.5, bold=True, color="991B1B")
    lbl.fill = PatternFill("solid", fgColor="FEF2F2")
    lbl.alignment = Alignment(horizontal="right", vertical="center", wrap_text=True)

    # Classic Excel-compatible join formula (works in Excel 2007–365 & LibreOffice with zero _xlfn issues)
    parts = [f'IF(H{r}="ระงับสิทธิ์แล้ว",B{r}&" ","")' for r in range(first_row, last_row + 1)]
    revoked_formula = f'=IF(COUNTIF(H{first_row}:H{last_row},"ระงับสิทธิ์แล้ว")=0,"— ยังไม่มีรหัสที่ถูกระงับ —",SUBSTITUTE(TRIM({"&".join(parts)})," ",","))'
    ws.merge_cells(start_row=rev_row, start_column=4, end_row=rev_row, end_column=9)
    val = ws.cell(row=rev_row, column=4, value=revoked_formula)
    val.font = Font(name="Consolas", size=11, bold=True, color="991B1B")
    val.fill = PatternFill("solid", fgColor="FFFFFF")
    val.alignment = Alignment(horizontal="left", vertical="center", indent=1)

    for col_i in range(1, 10):
        ws.cell(row=rev_row, column=col_i).border = Border(
            left=thin, right=thin, top=med_crimson, bottom=med_crimson
        )

    # Footer Tip (Row rev_row + 1)
    tip_row = rev_row + 1
    ws.row_dimensions[tip_row].height = 22
    ws.merge_cells(start_row=tip_row, start_column=1, end_row=tip_row, end_column=9)
    tip = ws.cell(
        row=tip_row,
        column=1,
        value="คำแนะนำ: ช่องสีขาวสามารถพิมพ์กรอกได้ทันที · เลือกสถานะในคอลัมน์ H เพื่ออัปเดตสรุปยอดและรหัสระงับอัตโนมัติ · ดูขั้นตอนละเอียดในแท็บ 'คู่มือการใช้งานและระงับสิทธิ์'",
    )
    tip.font = Font(name="Tahoma", size=9.5, italic=True, color="475569")
    tip.alignment = Alignment(horizontal="left", vertical="center")

    # Freeze header + Print A4 Landscape 1-page fit
    ws.freeze_panes = "A6"
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 1
    ws.page_margins.left = 0.35
    ws.page_margins.right = 0.35
    ws.page_margins.top = 0.4
    ws.page_margins.bottom = 0.4

    # Sheet 2: Quick Thai Guide
    ws2 = wb.create_sheet("คู่มือการใช้งานและระงับสิทธิ์")
    ws2.views.sheetView[0].showGridLines = True
    ws2.column_dimensions["A"].width = 8
    ws2.column_dimensions["B"].width = 28
    ws2.column_dimensions["C"].width = 82

    ws2.merge_cells("A1:C1")
    ws2["A1"] = "คู่มือผู้ดูแลระบบ: การมอบรหัส Access Key และวิธีระงับสิทธิ์รายบุคคล"
    ws2["A1"].font = Font(name="Tahoma", size=14, bold=True, color="FFFFFF")
    ws2["A1"].fill = PatternFill("solid", fgColor=CRIMSON)
    ws2["A1"].alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws2.row_dimensions[1].height = 34

    guide_rows = [
        ("1", "การส่งมอบโปรแกรมให้นิติกร", f"ส่งไฟล์ตัวติดตั้ง GPC-Drafter-Setup-v{app_version}.exe ให้นิติกร พร้อมแจ้งรหัส Access Key เฉพาะตัวของท่านนั้น 1 รหัส (จากคอลัมน์ C ในแผ่นที่ 1)"),
        ("2", "การบันทึกทะเบียนควบคุม", "กรอก ยศ–ชื่อ–สกุล, ตำแหน่ง, ชื่อเครื่อง/เลขครุภัณฑ์ และวันที่มอบรหัส ลงในแผ่นที่ 1 แล้วเปลี่ยนสถานะในคอลัมน์ H เป็น 'ใช้งานอยู่'"),
        ("3", "การใช้งานฝั่งเครื่องนิติกร", "นิติกรกรอก Access Key เพียงครั้งเดียวตอนติดตั้งครั้งแรก (ไม่ต้องต่อเน็ตขณะติดตั้ง) จากนั้นเปิดใช้งานได้ทุกวันโดยไม่ต้อง Login ซ้ำ และซิงค์ขึ้นเว็บอัตโนมัติเมื่อมีเน็ต"),
        ("4", "การอัปเดตเวอร์ชันใหม่ทับ", "เมื่อมีตัวติดตั้งรุ่นใหม่ในอนาคต นิติกรดับเบิลคลิกติดตั้งทับได้ทันที ระบบจะจำรหัสสิทธิ์เดิม (GPC-XX) และเก็บสำนวนเดิมไว้ครบโดยไม่ต้องกรอกรหัสใหม่"),
        ("5", "วิธีระงับสิทธิ์รายบุคคล", "กรณีนิติกรย้ายงานหรือเครื่องสูญหาย: เปลี่ยนสถานะบุคคลนั้นในคอลัมน์ H เป็น 'ระงับสิทธิ์แล้ว' → คัดลอกค่าจากช่องสีแดง (แถวที่ 17) ไปวางใน Vercel โปรเจกต์ gpc-drafter-web → Settings → Environment Variables ชื่อ REVOKED_ACCESS_KEYS แล้วกด Redeploy"),
        ("6", "ผลหลังระงับสิทธิ์", f"เครื่องที่ใช้รหัสดังกล่าวจะถูกปฏิเสธการซิงค์ขึ้นเว็บ {portal_url} ทันที (HTTP 403 ACCESS_KEY_REVOKED) และไม่สามารถปลอมแปลงเป็นรหัสของนิติกรท่านอื่นได้"),
    ]
    ws2.row_dimensions[3].height = 26
    for idx, text in enumerate(("ข้อ", "หัวข้อ", "รายละเอียดขั้นตอน"), start=1):
        hc = ws2.cell(row=3, column=idx, value=text)
        hc.font = Font(name="Tahoma", size=10.5, bold=True, color="FFFFFF")
        hc.fill = PatternFill("solid", fgColor=NAVY_HEADER)
        hc.alignment = Alignment(horizontal="center", vertical="center")
        hc.border = header_border

    for offset, (num, topic, desc) in enumerate(guide_rows, start=4):
        ws2.row_dimensions[offset].height = 42
        c1 = ws2.cell(row=offset, column=1, value=num)
        c1.font = Font(name="Tahoma", size=11, bold=True, color=CRIMSON)
        c1.alignment = Alignment(horizontal="center", vertical="center")
        c1.fill = PatternFill("solid", fgColor=SLATE_BG)

        c2 = ws2.cell(row=offset, column=2, value=topic)
        c2.font = Font(name="Tahoma", size=10.5, bold=True, color="0F172A")
        c2.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        c3 = ws2.cell(row=offset, column=3, value=desc)
        c3.font = Font(name="Tahoma", size=10.5, color="1E293B")
        c3.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        for ci in range(1, 4):
            ws2.cell(row=offset, column=ci).border = cell_border

    ws2.page_setup.orientation = ws2.ORIENTATION_LANDSCAPE
    ws2.page_setup.paperSize = ws2.PAPERSIZE_A4
    ws2.sheet_properties.pageSetUpPr.fitToPage = True
    ws2.page_setup.fitToWidth = 1
    ws2.page_setup.fitToHeight = 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)
    print(f"XLSX_GENERATED {out_path} rows={len(records)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build editable Thai Excel workbook for 10-officer Access Keys.")
    parser.add_argument("--keys-file", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--app-version", default="1.9.0")
    parser.add_argument("--portal-url", default="https://gpc-drafter-web.vercel.app")
    args = parser.parse_args()
    build_workbook(Path(args.keys_file), Path(args.out), args.app_version, args.portal_url)


if __name__ == "__main__":
    main()
