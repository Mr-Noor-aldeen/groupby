(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };

  var SAMPLE = [
    'region,rep,amount,status',
    'North,Ana,"1,240.50",won',
    'North,Ben,980,won',
    'South,Ana,"1.000,25",won',
    'South,Cara,(500),lost',
    'East,Ben,750,won',
    'East,Ben,,open',
    'North,Cara,"2,010.00",won'
  ].join('\n');

  var state = { rows: null, output: null, fileName: 'data.csv' };

  function toCSV(rows) {
    return '\uFEFF' + rows.map(function (row) {
      return row.map(function (cell) {
        var s = String(cell == null ? '' : cell);
        return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(',');
    }).join('\r\n') + '\r\n';
  }

  function load(text, name) {
    var rows = GROUPBY.parseCsv(text);
    if (!rows.length) { alert('That file is empty.'); return; }
    state.rows = rows;
    if (name) state.fileName = name;
    buildControls();
    $('workspace').classList.remove('hidden');
    $('result').classList.remove('hidden');
    render();
    $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function buildControls() {
    var head = GROUPBY.headerNames(state.rows);

    var groupBox = $('group-columns');
    groupBox.innerHTML = '';
    head.forEach(function (name, index) {
      var label = document.createElement('label');
      var check = document.createElement('input');
      check.type = 'checkbox';
      check.value = String(index);
      check.checked = index === 0;
      check.addEventListener('change', render);
      label.appendChild(check);
      label.appendChild(document.createTextNode(name));
      groupBox.appendChild(label);
    });

    var valueSelect = $('value-column');
    valueSelect.innerHTML = '';
    head.forEach(function (name, index) {
      var option = document.createElement('option');
      option.value = String(index);
      option.textContent = name;
      valueSelect.appendChild(option);
    });
    var guess = 0;
    head.forEach(function (name, index) {
      if (/amount|total|price|value|qty|quantity|hours|cost|sum|revenue/i.test(name)) guess = index;
    });
    valueSelect.value = String(guess);
  }

  function groupIndexes() {
    return Array.prototype.slice.call($('group-columns').querySelectorAll('input'))
      .filter(function (input) { return input.checked; })
      .map(function (input) { return Number(input.value); });
  }

  function chosenMeasures() {
    var measures = [];
    var column = Number($('value-column').value);
    if ($('measure-count').checked) measures.push({ type: 'count' });
    ['sum', 'avg', 'min', 'max', 'distinct'].forEach(function (type) {
      if ($('measure-' + type).checked) measures.push({ type: type, column: column });
    });
    if (!measures.length) measures.push({ type: 'count' });
    return measures;
  }

  function render() {
    var groups = groupIndexes();
    if (!groups.length) {
      $('summary').textContent = 'Tick the column or columns that make a group.';
      $('preview').innerHTML = '';
      state.output = null;
      return;
    }

    var result = GROUPBY.aggregate(state.rows, {
      groupBy: groups,
      measures: chosenMeasures(),
      caseInsensitive: $('ignore-case').checked
    });

    var sort = $('sort').value;
    var table = result.rows;
    if (sort === 'name') table = GROUPBY.sortTable(table, 0, false);
    else if (sort === 'value') table = GROUPBY.sortTable(table, groups.length, true);
    else if (sort === 'value-asc') table = GROUPBY.sortTable(table, groups.length, false);

    var summary = '<span class="count">' + result.groupCount + '</span> group' + (result.groupCount === 1 ? '' : 's') +
      ' from <span class="count">' + result.dataRows + '</span> row' + (result.dataRows === 1 ? '' : 's') + '.';
    if (result.badValues.length) {
      summary += ' <span class="warn">Not a number, left out of the totals: ' + result.badValues.map(function (bad) {
        return bad.count + ' in ' + escapeHtml(bad.name);
      }).join(', ') + '.</span>';
    }
    $('summary').innerHTML = summary;

    var html = '<tr>' + table[0].map(function (name) { return '<th>' + escapeHtml(name) + '</th>'; }).join('') + '</tr>';
    var limit = Math.min(table.length, 12);
    for (var r = 1; r < limit; r++) {
      html += '<tr>' + table[r].map(function (cell) { return '<td class="mono">' + escapeHtml(cell) + '</td>'; }).join('') + '</tr>';
    }
    $('preview').innerHTML = html;
    if (table.length > limit) {
      $('more').textContent = 'Showing the first ' + (limit - 1) + ' of ' + (table.length - 1) + ' groups. The download has all of them.';
    } else {
      $('more').textContent = '';
    }
    state.output = toCSV(table);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Reads a file as text. UTF-8 first, and only when the bytes are not valid UTF-8 does it
  // fall back: Windows-1256 when the high bytes look Arabic, Windows-1252 otherwise.
  // Reads a file as text. The sniffing lives in core.js so it can be tested: UTF-8
  // first, then the UTF-16 byte order marks Excel writes, then the code-page guess.
  function readFileText(file, done) {
    var reader = new FileReader();
    reader.onload = function () {
      var result = GROUPBY.decodeBytes(new Uint8Array(reader.result));
      done(result.text, result.encoding);
    };
    reader.readAsArrayBuffer(file);
  }

  function showEncoding(encoding) {
    var note = $('encoding-note');
    if (!note) return;
    if (encoding === 'utf-8') {
      note.textContent = '';
      note.classList.add('hidden');
      return;
    }
    note.textContent = 'Read as ' + encoding + '. If the text looks wrong, save the file as CSV UTF-8 and load it again.';
    note.classList.remove('hidden');
  }

  $('drop').addEventListener('click', function () { $('file').click(); });
  $('drop').addEventListener('dragover', function (e) { e.preventDefault(); $('drop').classList.add('hot'); });
  $('drop').addEventListener('dragleave', function () { $('drop').classList.remove('hot'); });
  $('drop').addEventListener('drop', function (e) {
    e.preventDefault();
    $('drop').classList.remove('hot');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      var file = e.dataTransfer.files[0];
      readFileText(file, function (text, encoding) { showEncoding(encoding); load(text, file.name); });
    }
  });
  $('file').addEventListener('change', function () {
    if (!this.files || !this.files[0]) return;
    var file = this.files[0];
    readFileText(file, function (text, encoding) { showEncoding(encoding); load(text, file.name); });
  });
  $('sample').addEventListener('click', function () { load(SAMPLE, 'sample-sales.csv'); });
  $('paste-toggle').addEventListener('click', function () { $('paste-wrap').classList.toggle('hidden'); });
  $('paste-go').addEventListener('click', function () {
    if (!$('paste').value.trim()) return;
    load($('paste').value, 'pasted.csv');
  });

  ['value-column', 'ignore-case', 'sort', 'measure-count', 'measure-sum', 'measure-avg', 'measure-min', 'measure-max', 'measure-distinct'].forEach(function (id) {
    $(id).addEventListener('input', function () { if (state.rows) render(); });
    $(id).addEventListener('change', function () { if (state.rows) render(); });
  });

  $('download').addEventListener('click', function () {
    if (!state.output) return;
    var blob = new Blob([state.output], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = state.fileName.replace(/\.(csv|txt)$/i, '') + '-grouped.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  });

  $('reset').addEventListener('click', function () {
    state.rows = null;
    state.output = null;
    $('workspace').classList.add('hidden');
    $('result').classList.add('hidden');
    $('paste').value = '';
    $('file').value = '';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
})();
