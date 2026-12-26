// 대시보드와 도구 페이지에서 사용하는 브라우저 유틸리티.
const LoaWeb = (() => {
  function sheetCsvUrl(id, sheet, {header = true, bust = Date.now()} = {}) {
    const query = new URLSearchParams({tqx: 'out:csv', sheet, t: String(bust)});
    if (header) query.set('headers', '1');
    return 'https://docs.google.com/spreadsheets/d/' + id + '/gviz/tq?' + query;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  return {sheetCsvUrl, escapeHtml};
})();
