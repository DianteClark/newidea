"""Batch 1 levels. Edit the ASCII layouts here, then run: python3 tools/build_levels.py

Legend (one char per cell):
  .  random tile        #  no cell (void)
  C  crate (1 layer)    D  crate (2)        E  crate (3)
  Z  zombie (1 hit)     Y  zombie (2 hits)
  w  barbed wire        g  goo (1 layer)    G  goo (2 layers)
  q  goo + wire         S  survivor starts here
Portals: (entryX, entryY, exitX, exitY) — tiles leave the bottom of entry and come out the top of exit.
"""
import json, os

TOK = {'.': '.', '#': '#', 'C': 'c1', 'D': 'c2', 'E': 'c3', 'Z': 'z1', 'Y': 'z2',
       'w': 'w', 'g': 'g1', 'G': 'g2', 'q': 'g1+w', 'S': 'S'}

def board(rows, goals, colors=None, portals=None, survivors=None):
    w = len(rows[0])
    assert all(len(r) == w for r in rows), rows
    b = {'layout': [' '.join(TOK[ch] for ch in r) for r in rows], 'goals': goals}
    if colors: b['colors'] = colors
    if portals: b['portals'] = [list(p) for p in portals]
    if survivors: b['survivors'] = survivors
    return b

def collect(res, n): return {'type': 'collect', 'res': res, 'n': n}
def obj(kind, n=None):
    g = {'type': kind}
    if n is not None: g['n'] = n
    return g

C4 = ['wood', 'stone', 'food', 'water']
C5 = ['wood', 'stone', 'food', 'water', 'scrap']
C5A = ['wood', 'stone', 'food', 'water', 'ammo']
FULL8 = ['........'] * 8
FULL9 = ['.........'] * 9

L = []
def level(name, moves, colors, boards, intro=None):
    L.append({'id': len(L) + 1, 'name': name, 'moves': moves, 'colors': colors, 'boards': boards, **({'intro': intro} if intro else {})})

# 1 — learn to match
level('First Haul', 16, C4, [board(FULL8, [collect('wood', 30)])],
      intro='Swipe to swap two supplies. Line up 3 or more of the same kind to collect them.')

# 2 — two goals
level('Stockpile', 18, C4, [board([
    '#......#',
    '........',
    '........',
    '........',
    '........',
    '........',
    '........',
    '#......#'], [collect('wood', 30), collect('stone', 30)])],
    intro='Match 4 in a row to make a Rocket. Swipe or tap it to clear a whole line.')

# 3 — scrap
level('Scrap Run', 20, C5, [board([
    '##....##',
    '#......#',
    '........',
    '........',
    '........',
    '........',
    '#......#',
    '##....##'], [collect('scrap', 25), collect('water', 25)])],
    intro='Match in an L or T shape to make a Grenade that blasts everything around it.')

# 4 — crates
level('Supply Crates', 22, C5, [board([
    '........',
    '........',
    '........',
    '........',
    '........',
    'C......C',
    'CC.CC.CC',
    'CCCCCCCC'], [obj('crate')])],
    intro='Crates block the way. Make matches next to them to break them open.')

# 5 — heavy crates
level('Heavy Crates', 22, C5, [board([
    '........',
    '........',
    '.DD..DD.',
    '.DD..DD.',
    '........',
    'C.C..C.C',
    '........',
    'CCCCCCCC'], [obj('crate')])],
    intro='Some crates take two hits.')

# 6 — barbed wire
level('Barbed Wire', 24, C5, [board([
    'w......w',
    '.w....w.',
    '..w..w..',
    '...ww...',
    '...ww...',
    '..w..w..',
    '.w....w.',
    'w......w'], [obj('wire')])],
    intro='Wired supplies are stuck in place. Match them to cut them free.')

# 7 — goo
level('Goo Spill', 20, C5, [board([
    '........',
    '.g....g.',
    '..gggg..',
    '.gggggg.',
    '.gggggg.',
    '..gggg..',
    '.g....g.',
    'gg....gg'], [obj('goo')])],
    intro='Zombie goo! Make matches on top of it to scrub it away.')

# 8 — zombies
level('Walkers', 20, C5, [board([
    '........',
    '.Z....Z.',
    '........',
    '...ZZ...',
    '........',
    'Z......Z',
    '.Z....Z.',
    '........'], [obj('zombie'), collect('food', 35)])],
    intro='Zombies! Take them down with matches next to them, or with Rockets and Grenades.')

# 9 — ammo + mixed
level('Barricade', 22, ['wood', 'stone', 'food', 'water', 'ammo'], [board([
    '........',
    '........',
    '........',
    'Cw.CwC.w',
    'wC.wCw.C',
    '........',
    '........',
    '........'], [obj('crate'), obj('wire'), collect('ammo', 32)])],
    intro='Ammo! You will need plenty of it to hold off the horde.')

# 10 — rescue survivors
level('Survivors', 24, C5, [board(['....S....'] + FULL9[:7], [obj('survivor', 4)], survivors={'total': 4, 'max': 2})],
    intro='Survivors need rescuing! Clear the way below them so they reach the bottom of the board.')

# 11 — broken ground (diagonal falling)
level('Broken Ground', 22, C5, [board([
    '##....##',
    '#......#',
    '........',
    '...##...',
    '...##...',
    '.gg..gg.',
    '#gg..gg#',
    '##....##'], [obj('goo'), collect('water', 25)])])

# 12 — thick goo
level('Thick Goo', 24, C5, [board([
    '........',
    '.g....g.',
    '..GGGG..',
    '.gGGGGg.',
    '.gGGGGg.',
    '..GGGG..',
    '.g....g.',
    '........'], [obj('goo')])])

# 13 — zombie pack
level('Zombie Pack', 16, C5, [board([
    '.........',
    '.Y.....Y.',
    '.........',
    '...Y.Y...',
    '..Z.Y.Z..',
    '...Y.Y...',
    '.........',
    '.Y.....Y.',
    '.........'], [obj('zombie')])])

# 14 — wire maze
level('Wire Maze', 24, ['wood', 'stone', 'food', 'scrap', 'ammo'], [board([
    'C.w..w.C',
    '..w..w..',
    'ww.CC.ww',
    '...CC...',
    '...CC...',
    'ww.CC.ww',
    '..w..w..',
    'C.w..w.C'], [obj('wire'), obj('crate')])])

# 15 — portals
level('The Tunnel', 26, C5, [board([
    '.........',
    '.........',
    '.........',
    '.........',
    '#########',
    'ggggggggg',
    '.g.....g.',
    '.g.....g.',
    'ggggggggg'], [obj('goo')],
    portals=[(x, 3, 8 - x, 5) for x in range(9)])],
    intro='Portals! Supplies that drop into a portal come out the other side.')

# 16 — portal rescue
level('Underpass', 30, C5, [board([
    '#...S...#',
    '.........',
    '.........',
    '.........',
    '##.....##',
    '#########',
    '..C...C..',
    '.........',
    '.........'], [obj('survivor', 3), obj('crate')],
    portals=[(x, 4, x, 6) for x in range(2, 7)] + [(0, 3, 0, 6), (1, 3, 1, 6), (7, 3, 7, 6), (8, 3, 8, 6)],
    survivors={'total': 3, 'max': 2})])

# 17 — fortress
level('Fortress', 24, C5, [board([
    '.........',
    '.........',
    '..CCCCC..',
    '..CDDDC..',
    '..CDEDC..',
    '..CDDDC..',
    '..CCCCC..',
    '.........',
    '.........'], [obj('crate')])])

# 18 — outbreak
level('Outbreak', 22, C5A, [board([
    '.........',
    '.ggg.ggg.',
    '.gYg.gYg.',
    '.ggg.ggg.',
    '.........',
    '.ggg.ggg.',
    '.gYg.gYg.',
    '.ggg.ggg.',
    '.........'], [obj('zombie'), obj('goo')])])

# 19 — two boards
level('Two Fronts', 36, C5, [
    board([
        '........',
        '........',
        '........',
        '........',
        '........',
        'C.CCCC.C',
        'CCCCCCCC',
        'CCCCCCCC'], [obj('crate')]),
    board([
        '........',
        '.gg..gg.',
        '.gg..gg.',
        '........',
        '........',
        '.gg..gg.',
        '.gg..gg.',
        '........'], [obj('goo'), collect('food', 20)]),
], intro='Two boards! Finish the first board to move on to the second. Your moves carry over.')

# 20 — last stand
level('Last Stand', 48, C5A, [
    board([
        '.........',
        '.w.w.w.w.',
        '.........',
        'Z.Z.Z.Z.Z',
        '.........',
        '.w.w.w.w.',
        '.........',
        'CCCCCCCCC'], [obj('wire'), obj('zombie'), obj('crate')]),
    board([
        '#...S...#',
        '.........',
        '.........',
        '.........',
        '#########',
        '.g.g.g.g.',
        '.........',
        'g.g.g.g.g'], [obj('survivor', 3), obj('goo')],
        portals=[(x, 3, x, 5) for x in range(9)],
        survivors={'total': 3, 'max': 2}),
])

out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'levels', 'batch-01.json')
json.dump({'batch': 1, 'name': 'The Outskirts', 'levels': L}, open(out, 'w'), indent=1)
print('wrote', len(L), 'levels')
