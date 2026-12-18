"""ストアのスクリーンショット用（docs/store/screenshots.md）。
capture.js で撮った画面に、上の時計の表示・見出し・背景を足して、App Store の 6.9 インチ（1290×2796）の画像にする。
使い方：python3 compose.py <撮った画面のフォルダ> <書き出し先のフォルダ> <M PLUS 2 のフォントのフォルダ>
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

RAW, OUT, FONTS = sys.argv[1:4]
BOLD = os.path.join(FONTS, '700Bold/MPLUS2_700Bold.ttf')
SEMIBOLD = os.path.join(FONTS, '600SemiBold/MPLUS2_600SemiBold.ttf')
MEDIUM = os.path.join(FONTS, '500Medium/MPLUS2_500Medium.ttf')

W, H = 1290, 2796
BG = (14, 14, 17)
STATUS_BG = (10, 10, 12)
# 見出しと補足。書いてあることがアプリでできること（ストアの説明文）と合っているか、変えるときは確かめる
CAPTIONS = [
    ('次のオイル交換が\nひと目で分かる', '走り方から、交換の時期を見積もります'),
    ('クルマの維持費を\n自動でまとめる', '給油・保険・駐車場まで、項目ごとに'),
    ('燃費も\n給油の記録から自動で', '満タンの区間ごとに燃費を計算します'),
    ('レシートを\n撮るだけで記録', '金額・日付・走行距離を読み取ります'),
    ('車検・保険の期限を\n通知でお知らせ', '知らせる項目は、ひとつずつ選べます'),
]


def status_bar(w, h):
    """iPhone の上の時計・電波・Wi-Fi・電池の表示（Web 版には無いので描き足す）。1290 幅で描いてから縮める"""
    sb = Image.new('RGB', (w, h), STATUS_BG)
    d = ImageDraw.Draw(sb)
    mid = h // 2
    d.text((150, mid + 6), '9:41', font=ImageFont.truetype(SEMIBOLD, 52), fill='white', anchor='mm')
    x = w - 120
    d.rounded_rectangle((x - 30, mid - 14, x + 42, mid + 22), radius=10, outline='white', width=4)
    d.rectangle((x - 22, mid - 6, x + 30, mid + 14), fill='white')
    d.rounded_rectangle((x + 46, mid - 4, x + 52, mid + 12), radius=3, fill='white')
    x0 = w - 330
    for i in range(4):
        d.rounded_rectangle((x0 + i * 18, mid + 22 - (i + 1) * 9, x0 + i * 18 + 11, mid + 22), radius=3, fill='white')
    cx, cy = w - 225, mid + 20
    for r in (36, 24, 12):
        d.pieslice((cx - r, cy - r, cx + r, cy + r), 235, 305, fill='white')
        if r > 12:
            d.pieslice((cx - r + 7, cy - r + 7, cx + r - 7, cy + r - 7), 235, 305, fill=STATUS_BG)
    return sb


os.makedirs(OUT, exist_ok=True)
for i, (title, sub) in enumerate(CAPTIONS, 1):
    bg = Image.new('RGB', (W, H), BG)
    glow = Image.new('L', (W, H), 0)
    ImageDraw.Draw(glow).ellipse((-400, -700, W + 400, 1100), fill=120)
    bg.paste(Image.new('RGB', (W, H), (150, 10, 20)), (0, 0), glow.filter(ImageFilter.GaussianBlur(220)))
    d = ImageDraw.Draw(bg)
    d.multiline_text((W // 2, 300), title, font=ImageFont.truetype(BOLD, 108), fill='white', anchor='mm', align='center', spacing=26)
    d.text((W // 2, 520), sub, font=ImageFont.truetype(MEDIUM, 50), fill=(200, 200, 205), anchor='mm')

    raw = Image.open(os.path.join(RAW, f'raw{i}.png')).convert('RGB')
    sbh = round(162 * raw.width / 1290)
    screen = Image.new('RGB', (raw.width, sbh + raw.height))
    screen.paste(status_bar(1290, 162).resize((raw.width, sbh), Image.LANCZOS), (0, 0))
    screen.paste(raw, (0, sbh))
    sw, sh = screen.size
    x, y = (W - sw) // 2, 625

    shadow = Image.new('L', (W, H), 0)
    ImageDraw.Draw(shadow).rounded_rectangle((x, y + 20, x + sw, y + sh + 20), radius=70, fill=170)
    bg.paste((0, 0, 0), (0, 0), shadow.filter(ImageFilter.GaussianBlur(40)))
    mask = Image.new('L', (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), radius=70, fill=255)
    bg.paste(screen, (x, y), mask)
    ImageDraw.Draw(bg).rounded_rectangle((x - 2, y - 2, x + sw + 1, y + sh + 1), radius=72, outline=(70, 70, 78), width=5)
    path = os.path.join(OUT, f'ijilog-{i}.png')
    bg.save(path)
    print(f'書き出し：{path}')
