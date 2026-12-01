# 生成 App 图标：大头小人 + 牙签剑，暖橙色背景
from PIL import Image, ImageDraw
import os

S = 1024
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
INK = (58, 36, 20)

def draw(maskable=False):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 背景：上浅下深的暖橙色
    bg = Image.new('RGBA', (S, S))
    for y in range(S):
        t = y / S
        c = (int(255 - 20 * t), int(196 - 70 * t), int(110 - 60 * t), 255)
        ImageDraw.Draw(bg).line([(0, y), (S, y)], fill=c)
    mask = Image.new('L', (S, S), 0)
    r = 0 if maskable else 220
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=r, fill=255)
    img.paste(bg, (0, 0), mask)
    d = ImageDraw.Draw(img)
    k = 0.78 if maskable else 1.0  # maskable 图标要留安全边距
    cx, cy = S / 2, S / 2 + 30 * k
    sc = lambda v: v * k

    # 桌面
    d.ellipse([cx - sc(400), cy + sc(250), cx + sc(400), cy + sc(390)], fill=(217, 160, 102), outline=INK, width=int(sc(16)))
    # 牙签剑（在头后面）
    d.line([(cx + sc(150), cy + sc(260)), (cx + sc(390), cy - sc(330))], fill=INK, width=int(sc(56)))
    d.line([(cx + sc(150), cy + sc(260)), (cx + sc(390), cy - sc(330))], fill=(240, 214, 168), width=int(sc(30)))
    # 头
    R = sc(270)
    d.ellipse([cx - R, cy - R - sc(60), cx + R, cy + R - sc(60)], fill=(255, 217, 184), outline=INK, width=int(sc(18)))
    # 头发
    d.chord([cx - R - sc(10), cy - R - sc(80), cx + R + sc(10), cy + R - sc(80)], 180, 360, fill=(74, 44, 26), outline=INK, width=int(sc(18)))
    d.polygon([(cx - sc(20), cy - R - sc(70)), (cx + sc(60), cy - R - sc(170)), (cx + sc(80), cy - R - sc(50))], fill=(74, 44, 26), outline=INK)
    # 眼睛
    for ex in (-1, 1):
        x = cx + ex * sc(105)
        d.ellipse([x - sc(34), cy - sc(20), x + sc(34), cy + sc(70)], fill=INK)
        d.ellipse([x - sc(10), cy - sc(5), x + sc(14), cy + sc(19)], fill=(255, 255, 255))
        # 腮红
        bx = cx + ex * sc(175)
        d.ellipse([bx - sc(45), cy + sc(85), bx + sc(45), cy + sc(130)], fill=(255, 140, 140, 160))
    # 笑嘴
    d.arc([cx - sc(80), cy + sc(40), cx + sc(80), cy + sc(170)], 20, 160, fill=INK, width=int(sc(20)))
    # 小蚂蚁
    ax, ay = cx - sc(330), cy + sc(250)
    for i, rr in enumerate((40, 30, 36)):
        x = ax + (i - 1) * sc(62)
        d.ellipse([x - sc(rr), ay - sc(rr), x + sc(rr), ay + sc(rr)], fill=(90, 47, 28), outline=INK, width=int(sc(8)))
    return img

for name, size, mk in [('icon-512.png', 512, False), ('icon-192.png', 192, False), ('maskable-512.png', 512, True),
                       ('apple-touch-icon.png', 180, True), ('favicon-64.png', 64, False)]:
    im = draw(mk).resize((size, size), Image.LANCZOS)
    if name == 'apple-touch-icon.png':
        im = im.convert('RGB')
    im.save(os.path.join(OUT, name))
    print('saved', name)
