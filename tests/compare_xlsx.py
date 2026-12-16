"""Compare deux classeurs : toutes les cellules (valeur ou formule, style) doivent être identiques,
sauf celles listées. Usage : python3 tests/compare_xlsx.py avant.xlsx apres.xlsx "A3,B3,..." [attendu.json]
Affiche OK ou la liste des écarts ; code de sortie 1 en cas d'écart."""
import sys, json, openpyxl
a, b, allowed = sys.argv[1], sys.argv[2], set(x for x in sys.argv[3].split(',') if x)
exp = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
wa, wb = openpyxl.load_workbook(a), openpyxl.load_workbook(b)
bad = []
if wa.sheetnames != wb.sheetnames: bad.append(('feuilles', wa.sheetnames, wb.sheetnames))
for sn in wa.sheetnames:
    sa, sb = wa[sn], wb[sn]
    mr, mc = max(sa.max_row, sb.max_row), max(sa.max_column, sb.max_column)
    for row in range(1, mr + 1):
        for col in range(1, min(mc, 400) + 1):
            ca, cb = sa.cell(row, col), sb.cell(row, col)
            ref = ca.coordinate
            if ref in allowed:
                if ref in exp and cb.value != exp[ref]: bad.append((sn, ref, 'attendu', exp[ref], 'obtenu', cb.value))
                continue
            if ca.value != cb.value: bad.append((sn, ref, ca.value, cb.value))
            elif ca.style_id != cb.style_id and (ca.value is not None): bad.append((sn, ref, 'style', ca.style_id, cb.style_id))
    if sa.merged_cells.ranges != sb.merged_cells.ranges: bad.append((sn, 'fusions'))
    if dict(sa.column_dimensions.items()).keys() != dict(sb.column_dimensions.items()).keys() and not exp.get('_cols'): pass
print('OK' if not bad else 'ECARTS %d' % len(bad))
for x in bad[:30]: print(x)
sys.exit(1 if bad else 0)
