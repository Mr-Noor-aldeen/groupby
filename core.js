/* Grouping rows and summarising them: the pivot table people build by hand. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GROUPBY = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Arabic-locale Excel writes digits as U+0660..U+0669, Persian as U+06F0..U+06F9, and uses
  // U+066B, U+066C and U+066A for the decimal point, thousands mark and percent sign.
  // Read them as the ordinary characters so a file straight out of an Arabic spreadsheet works.
  function asciiDigits(text) {
    return String(text == null ? '' : text)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06f0-\u06f9]/g, function (d) { return String(d.charCodeAt(0) - 0x06f0); })
      .replace(/\u066b/g, '.')
      .replace(/\u066c/g, ',')
      .replace(/\u066a/g, '%');
  }


  var BLANK = '(blank)';

  function parseCsv(text) {
    var source = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    var firstLine = source.split(/\r?\n/)[0] || '';
    var delimiter = ',';
    var best = 0;
    [',', ';', '\t'].forEach(function (candidate) {
      var count = firstLine.split(candidate).length - 1;
      if (count > best) { best = count; delimiter = candidate; }
    });

    var rows = [], row = [], field = '', inQuotes = false, i = 0;
    while (i < source.length) {
      var ch = source[i];
      if (inQuotes) {
        if (ch === '"') {
          if (source[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        field += ch; i++; continue;
      }
      if (ch === '"') { inQuotes = true; i++; continue; }
      if (ch === delimiter) { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += ch; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) {
      return r.length > 1 || (r.length === 1 && String(r[0]).trim() !== '');
    });
  }

  function needsQuotes(value) {
    return /[",\n\r]/.test(value) || /^\s|\s$/.test(value);
  }

  function toCsv(rows) {
    return rows.map(function (row) {
      return row.map(function (cell) {
        var text = cell == null ? '' : String(cell);
        return needsQuotes(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      }).join(',');
    }).join('\n');
  }

  // Reads the numbers people actually paste into a column: 1,240.50 / 1.240,50 / (500) / $12 / 12-
  // Returns a number, or null when the cell is not a single readable number.
  function parseNumber(value) {
    if (value == null) return null;
    var text = asciiDigits(String(value).trim());
    if (text === '') return null;
    var negative = false;
    if (/^\(.*\)$/.test(text)) { negative = true; text = text.slice(1, -1).trim(); }
    if (/-\s*$/.test(text)) { negative = true; text = text.replace(/-\s*$/, '').trim(); }
    // A percentage is not an amount: totalling it would be wrong, so it is reported, not summed.
    if (text.indexOf('%') > -1) return null;
    text = text.replace(/[^\d.,\-]/g, '');
    if (text === '' || text === '-') return null;
    if (/[^0-9.,\-]/.test(text)) return null;

    var lastComma = text.lastIndexOf(',');
    var lastDot = text.lastIndexOf('.');
    if (lastComma > -1 && lastDot > -1) {
      if (lastComma > lastDot) { text = text.replace(/\./g, '').replace(',', '.'); }
      else { text = text.replace(/,/g, ''); }
    } else if (lastComma > -1) {
      var afterComma = text.length - lastComma - 1;
      var commas = (text.match(/,/g) || []).length;
      if (commas > 1 || afterComma === 3) { text = text.replace(/,/g, ''); }
      else { text = text.replace(',', '.'); }
    }
    var number = Number(text);
    if (!isFinite(number)) return null;
    return negative ? -number : number;
  }

  function headerNames(rows) {
    return (rows && rows[0] ? rows[0] : []).map(function (name, i) {
      return String(name == null || name === '' ? 'column ' + (i + 1) : name);
    });
  }

  function normalizeMeasures(measures, header) {
    return (measures || [{ type: 'count' }]).map(function (measure) {
      var type = measure.type || 'count';
      var column = measure.column === undefined || measure.column === null ? null : Number(measure.column);
      var name = column === null ? '' : header[column];
      var label = measure.label;
      if (!label) {
        if (type === 'count') label = 'Rows';
        else if (type === 'distinct') label = 'Distinct ' + name;
        else label = type.charAt(0).toUpperCase() + type.slice(1) + ' of ' + name;
      }
      return { type: type, column: column, label: label };
    });
  }

  function aggregate(rows, options) {
    options = options || {};
    var header = headerNames(rows);
    var groupBy = (options.groupBy || []).map(Number);
    var measures = normalizeMeasures(options.measures, header);
    var caseInsensitive = options.caseInsensitive !== false;
    var trimKeys = options.trimKeys !== false;

    var order = [];
    var groups = Object.create(null);
    var bad = Object.create(null);

    function keyOf(row, index) {
      var text = row[index] == null ? '' : String(row[index]);
      if (trimKeys) text = text.trim();
      return caseInsensitive ? text.toLowerCase() : text;
    }

    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var parts = groupBy.map(function (index) { return keyOf(row, index); });
      var key = parts.join('\u0001');
      var group = groups[key];
      if (!group) {
        group = {
          keys: groupBy.map(function (index) {
            var text = row[index] == null ? '' : String(row[index]).trim();
            return text === '' ? BLANK : text;
          }),
          count: 0,
          slots: measures.map(function () { return { sum: 0, n: 0, min: null, max: null, seen: Object.create(null), distinct: 0 }; })
        };
        groups[key] = group;
        order.push(key);
      }
      group.count++;

      for (var m = 0; m < measures.length; m++) {
        var measure = measures[m];
        var slot = group.slots[m];
        if (measure.type === 'count') continue;
        if (measure.column === null || isNaN(measure.column)) continue;
        var raw = row[measure.column];
        if (measure.type === 'distinct') {
          var text = raw == null ? '' : String(raw);
          if (trimKeys) text = text.trim();
          if (caseInsensitive) text = text.toLowerCase();
          if (text !== '' && !slot.seen[text]) { slot.seen[text] = true; slot.distinct++; }
          continue;
        }
        var number = parseNumber(raw);
        if (number === null) {
          var cellText = raw == null ? '' : String(raw).trim();
          if (cellText !== '') {
            bad[measure.column] = (bad[measure.column] || 0) + 1;
          }
          continue;
        }
        slot.sum += number;
        slot.n++;
        if (slot.min === null || number < slot.min) slot.min = number;
        if (slot.max === null || number > slot.max) slot.max = number;
      }
    }

    var outHeader = groupBy.map(function (index) { return header[index]; })
      .concat(measures.map(function (measure) { return measure.label; }));

    var out = [outHeader];
    order.forEach(function (key) {
      var group = groups[key];
      var row = group.keys.slice();
      for (var m = 0; m < measures.length; m++) {
        var measure = measures[m];
        var slot = group.slots[m];
        var value;
        if (measure.type === 'count') value = group.count;
        else if (measure.type === 'distinct') value = slot.distinct;
        else if (measure.type === 'sum') value = slot.n ? round(slot.sum) : '';
        else if (measure.type === 'avg') value = slot.n ? round(slot.sum / slot.n) : '';
        else if (measure.type === 'min') value = slot.n ? round(slot.min) : '';
        else if (measure.type === 'max') value = slot.n ? round(slot.max) : '';
        else value = '';
        row.push(value);
      }
      out.push(row);
    });

    var badValues = Object.keys(bad).map(function (index) {
      return { column: Number(index), name: header[index], count: bad[index] };
    }).sort(function (a, b) { return b.count - a.count; });

    return {
      rows: out,
      headers: outHeader,
      groupCount: order.length,
      dataRows: Math.max(0, rows.length - 1),
      measures: measures,
      badValues: badValues
    };
  }

  function round(number) {
    return Math.round(number * 1e6) / 1e6;
  }

  // Sorts a table (first row is the header) by one column, numbers before text.
  function sortTable(rows, index, descending) {
    var head = rows[0];
    var body = rows.slice(1);
    body.sort(function (a, b) {
      var left = a[index], right = b[index];
      var leftNumber = typeof left === 'number' ? left : parseNumber(left);
      var rightNumber = typeof right === 'number' ? right : parseNumber(right);
      var result;
      if (leftNumber !== null && rightNumber !== null) result = leftNumber - rightNumber;
      else result = String(left).localeCompare(String(right), undefined, { sensitivity: 'base' });
      return descending ? -result : result;
    });
    return [head].concat(body);
  }

    // Reading the bytes of a file the person dropped in. UTF-8 first, then the two byte order
  // marks that mean UTF-16 - which is what Excel's "Unicode Text" export writes, and the export
  // Arabic speakers reach for because it is the one that keeps Arabic intact. Without this the
  // UTF-16 file falls through to the code-page guess and every character arrives as garbage.
  // Scores a decoding: Arabic letters and ordinary printable text count in its favour,
  // control characters and replacement characters count hard against it.
  function badness(text) {
    var bad = 0, good = 0, n = text.length;
    for (var i = 0; i < n; i++) {
      var c = text.charCodeAt(i);
      if (c === 0 || (c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c === 0xFFFD) { bad++; continue; }
      if (c < 0x7F) { good++; continue; }
      if ((c >= 0x0600 && c <= 0x06FF) || (c >= 0xFB50 && c <= 0xFEFF)) { good += 2; continue; }
      if ((c >= 0x00A0 && c <= 0x024F) || (c >= 0x2000 && c <= 0x206F) || (c >= 0x0600 && c <= 0x065F)) { good++; continue; }
      if (c === 0x20AC || c === 0x2018 || c === 0x2019 || c === 0x201C || c === 0x201D || c === 0x2013 || c === 0x2014) { good++; continue; }
      // Anything else - CJK, Hangul, private use, symbols - is what a single-byte Arabic file
      // turns into when it is read as UTF-16, so it counts against the reading.
      bad += 2;
    }
    return { bad: bad, score: good - bad * 4 };
  }

  function decodeBytes(bytes) {
    var b = bytes || new Uint8Array(0);
    if (!b.length) return { text: '', encoding: 'utf-8' };
    if (b.length >= 2 && b[0] === 0xFF && b[1] === 0xFE) {
      return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), encoding: 'utf-16le' };
    }
    if (b.length >= 2 && b[0] === 0xFE && b[1] === 0xFF) {
      return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), encoding: 'utf-16be' };
    }
    // No byte order mark. Excel and several ERP exports write UTF-16 without one, and an
    // Arabic file in that shape is mostly ASCII bytes in the low position plus 0x06 in the
    // high one, so a NUL count alone does not catch it and UTF-8 "succeeds" on the noise.
    // Decode every plausible way and keep the one with the fewest control characters.
    var evenNul = 0, oddNul = 0, pairs = 0;
    for (var i = 0; i + 1 < b.length; i += 2) {
      pairs++;
      if (b[i] === 0) evenNul++;
      if (b[i + 1] === 0) oddNul++;
    }
    if (pairs > 4 && oddNul > pairs * 0.6) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'utf-16le' };
    if (pairs > 4 && evenNul > pairs * 0.6) return { text: new TextDecoder('utf-16be').decode(b), encoding: 'utf-16be' };

    var candidates = [];
    if (pairs > 4 && b.length % 2 === 0) {
      try {
        var le = new TextDecoder('utf-16le').decode(b);
        var sl = badness(le);
        candidates.push({ encoding: 'utf-16le', text: le, bad: sl.bad, score: sl.score });
      } catch (error) { /* ignore */ }
      try {
        var be = new TextDecoder('utf-16be').decode(b);
        var sb = badness(be);
        candidates.push({ encoding: 'utf-16be', text: be, bad: sb.bad, score: sb.score });
      } catch (error) { /* ignore */ }
    }
    var utf8 = null;
    try {
      var u = new TextDecoder('utf-8', { fatal: true }).decode(b);
      var su = badness(u);
      utf8 = { encoding: 'utf-8', text: u, bad: su.bad, score: su.score };
    } catch (error) { /* not UTF-8 */ }
    if (utf8) candidates.push(utf8);

    if (candidates.length) {
      var best = candidates[0];
      for (var k = 1; k < candidates.length; k++) {
        // A UTF-16 reading wins only if it scores strictly better, so ordinary UTF-8 text
        // that happens to be even-length is never pulled into UTF-16 by a tie.
        if (candidates[k].score > best.score) best = candidates[k];
      }
      if (best.bad === 0 || best.encoding === 'utf-8') return { text: best.text, encoding: best.encoding };
      // every reading has control characters: fall through to the legacy single-byte path
    }
    var high = 0, run = 0, longestRun = 0;
    for (var j = 0; j < b.length; j++) {
      if (b[j] < 0x80) { run = 0; continue; }
      high++;
      run++;
      if (run > longestRun) longestRun = run;
    }
    var encoding = high && longestRun >= 2 ? 'windows-1256' : 'windows-1252';
    return { text: new TextDecoder(encoding).decode(b), encoding: encoding };
  }

return {
    BLANK: BLANK,
    parseCsv: parseCsv,
    toCsv: toCsv,
    parseNumber: parseNumber,
    headerNames: headerNames,
    aggregate: aggregate,
    sortTable: sortTable,
    decodeBytes: decodeBytes
  };
});
