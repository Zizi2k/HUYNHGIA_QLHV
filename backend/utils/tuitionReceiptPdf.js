const pdfmake = require('pdfmake');
const vfs = require('pdfmake/build/vfs_fonts.js');

for (const [file, data] of Object.entries(vfs)) {
  pdfmake.virtualfs.writeFileSync(file, Buffer.from(data, 'base64'));
}

pdfmake.setFonts({
  Roboto: {
    normal: 'Roboto-Regular.ttf',
    bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Italic.ttf',
    bolditalics: 'Roboto-MediumItalic.ttf',
  },
});

const ink = '#182635';
const rule = '#D7DFE7';

function labelLine(label, value, labelWidth = 130) {
  return {
    columnGap: 8,
    columns: [
      { text: label, width: labelWidth, bold: true },
      { ...(typeof value === 'object' && value !== null ? value : { text: value ?? '' }), width: '*' },
    ],
    margin: [0, 0, 0, 7],
  };
}

function signature(title, instruction, name) {
  return {
    width: '*',
    alignment: 'center',
    stack: [
      { text: title, bold: true },
      { text: instruction, italics: true, fontSize: 8, margin: [0, 3, 0, 42] },
      { text: name || ' ', bold: true },
    ],
  };
}

function buildTuitionReceiptPdf(receipt) {
  const { org, paymentDate, receiptNo, bookNo } = receipt;
  const divider = () => ({
    canvas: [{ type: 'line', x1: 0, y1: 0, x2: 495.28, y2: 0, lineWidth: 0.7, lineColor: rule }],
  });

  const docDefinition = {
    pageSize: 'A4',
    pageMargins: [50, 42, 50, 42],
    defaultStyle: { font: 'Roboto', fontSize: 10, color: ink, lineHeight: 1.12 },
    content: [
      {
        columnGap: 18,
        columns: [
          {
            width: '*',
            stack: [
              labelLine('Đơn vị:', org.unitName, 34),
              labelLine('Địa chỉ:', org.unitAddress, 34),
            ],
          },
          {
            width: 175,
            alignment: 'right',
            stack: [
              { text: 'Mẫu số 01 – TT', bold: true },
              {
                text: '(Ban hành theo Thông tư số 132/2018/TT-BTC\nngày 28/12/2018 của Bộ Tài chính)',
                fontSize: 8,
                italics: true,
                margin: [0, 3, 0, 0],
              },
            ],
          },
        ],
        margin: [0, 0, 0, 10],
      },
      divider(),
      {
        columns: [
          { text: '', width: 110 },
          {
            width: '*',
            alignment: 'center',
            stack: [
              { text: 'PHIẾU THU', bold: true, fontSize: 24, margin: [0, 0, 0, 4] },
              { text: `Ngày ${paymentDate.day} tháng ${paymentDate.month} năm ${paymentDate.year}`, italics: true },
            ],
          },
          {
            width: 110,
            stack: [labelLine('Quyển số:', bookNo, 49), labelLine('Số:', receiptNo, 49)],
          },
        ],
        margin: [0, 20, 0, 22],
      },
      labelLine('Họ và tên người nộp tiền:', receipt.payerName),
      labelLine('Mã học sinh:', receipt.studentCode),
      ...(receipt.studentClass || receipt.courseName ? [labelLine('Lớp / Khóa học:', [receipt.studentClass, receipt.courseName].filter(Boolean).join(' · '))] : []),
      ...(receipt.courseStart || receipt.courseEnd ? [labelLine('Thời gian khóa học:', `Từ ${receipt.courseStart || '—'} đến ${receipt.courseEnd || '—'}`)] : []),
      ...(receipt.method ? [labelLine('Hình thức thu:', receipt.method)] : []),
      ...(receipt.periodMonth ? [labelLine('Tháng áp dụng:', receipt.periodMonth)] : []),
      labelLine('Địa chỉ:', receipt.payerAddress || '........................................................'),
      labelLine('Lý do nộp:', receipt.reason),
      {
        table: {
          widths: ['*'],
          body: [[{
            stack: [
              labelLine('Số tiền:', { text: `${receipt.amountFormatted} đ`, bold: true, fontSize: 13 }),
              { ...labelLine('(Viết bằng chữ):', { text: receipt.amountInWords, italics: true }), margin: 0 },
            ],
          }]],
        },
        layout: {
          hLineWidth: () => 0.7,
          vLineWidth: () => 0,
          hLineColor: () => rule,
          fillColor: () => '#F4F7FA',
          paddingLeft: () => 0,
          paddingRight: () => 8,
          paddingTop: () => 8,
          paddingBottom: () => 8,
        },
        margin: [0, 6, 0, 14],
      },
      {
        columnGap: 18,
        columns: [
          labelLine('Kèm theo:', receipt.attachments || '................................................', 49),
          { ...labelLine('Chứng từ gốc:', receipt.originalDocuments || '........................', 65), width: 185 },
        ],
        margin: [0, 0, 0, 16],
      },
      divider(),
      {
        unbreakable: true,
        stack: [
          {
            columnGap: 8,
            columns: [
              signature('Giám đốc', '(Ký, họ tên, đóng dấu)', receipt.directorName),
              signature('Kế toán trưởng', '(Ký, họ tên)', receipt.accountantName),
              signature('Người nộp tiền', '(Ký, họ tên)', receipt.payerSignatureName),
              signature('Thủ quỹ', '(Ký, họ tên)', receipt.treasurerName),
            ],
            margin: [0, 15, 0, 16],
          },
          {
            text: `Đã nhận đủ số tiền (viết bằng chữ): ${receipt.amountInWords}`,
            fontSize: 9,
            italics: true,
          },
        ],
      },
    ],
  };

  return pdfmake.createPdf(docDefinition).getBuffer();
}

module.exports = { buildTuitionReceiptPdf };
