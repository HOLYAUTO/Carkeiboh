"""ストアのスクリーンショット用（docs/store/screenshots.md）。
capture.js で撮った画面に、上の時計の表示・見出し・背景を足して、App Store の 6.9 インチ（1290×2796）・6.3 インチ（1206×2622、ijilog-63-*.png）・iPad 13 インチ（2064×2752、ijilog-ipad-*.png）・iPhone Duo（外側 1398×2034、内側 2007×2853、ijilog-duo-*.png）の画像にする。
Google Play のスマートフォンのスクリーンショットは 9:16 でないと「サイズが無効」になるので、画面を縮めた 1242×2208 の画像（play-ijilog-*.png）と、タブレット用の 1440×2560（play-tablet-ijilog-*.png）も作る。
使い方：python3 compose.py <撮った画面のフォルダ> <書き出し先のフォルダ> <M PLUS 2 のフォントのフォルダ>
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

RAW, OUT, FONTS = sys.argv[1:4]
BOLD = os.path.join(FONTS, '700Bold/MPLUS2_700Bold.ttf')
SEMIBOLD = os.path.join(FONTS, '600SemiBold/MPLUS2_600SemiBold.ttf')
MEDIUM = os.path.join(FONTS, '500Medium/MPLUS2_500Medium.ttf')

# 書き出す形：（ファイル名の頭, 幅, 高さ, 見出しの位置, 補足の位置, 画面の上端, 画面の縮め方, 文字の大きさの倍率）
# 画面は縮めるだけ（1.0 より大きくすると、にじむ）
LAYOUTS = [
    ('ijilog', 1290, 2796, 300, 520, 625, 1.0, 1.0),  # App Store の 6.9 インチ
    ('ijilog-63', 1206, 2622, 270, 478, 560, 0.93, 1.0),  # App Store の 6.3 インチ（iPhone 6.1・6.3 インチの欄）
    ('ijilog-ipad', 2064, 2752, 330, 590, 680, 0.9, 1.25),  # App Store の iPad 13 インチ
    ('ijilog-duo-outer', 1398, 2034, 250, 455, 540, 0.67, 1.05),  # App Store の iPhone Duo（外側の画面）
    ('ijilog-duo-inner', 2007, 2853, 330, 600, 700, 0.97, 1.3),  # App Store の iPhone Duo（内側の画面）
    ('play-ijilog', 1242, 2208, 235, 425, 500, 0.76, 1.0),  # Google Play のスマートフォン（9:16）
    ('play-tablet-ijilog', 1440, 2560, 280, 500, 590, 0.88, 1.1),  # Google Play のタブレット 7・10 インチ（9:16）
]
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
for prefix, W, H, title_y, sub_y, top, scale, fs in LAYOUTS:
    for i, (title, sub) in enumerate(CAPTIONS, 1):
        bg = Image.new('RGB', (W, H), BG)
        glow = Image.new('L', (W, H), 0)
        ImageDraw.Draw(glow).ellipse((-400, -700, W + 400, 1100), fill=120)
        bg.paste(Image.new('RGB', (W, H), (150, 10, 20)), (0, 0), glow.filter(ImageFilter.GaussianBlur(220)))
        d = ImageDraw.Draw(bg)
        d.multiline_text((W // 2, title_y), title, font=ImageFont.truetype(BOLD, round(108 * fs)), fill='white', anchor='mm', align='center', spacing=round(26 * fs))
        d.text((W // 2, sub_y), sub, font=ImageFont.truetype(MEDIUM, round(50 * fs)), fill=(200, 200, 205), anchor='mm')

        raw = Image.open(os.path.join(RAW, f'raw{i}.png')).convert('RGB')
        sbh = round(162 * raw.width / 1290)
        screen = Image.new('RGB', (raw.width, sbh + raw.height))
        screen.paste(status_bar(1290, 162).resize((raw.width, sbh), Image.LANCZOS), (0, 0))
        screen.paste(raw, (0, sbh))
        if scale != 1.0:  # 縮めるだけ（広げるとにじむ）
            screen = screen.resize((round(screen.width * scale), round(screen.height * scale)), Image.LANCZOS)
        sw, sh = screen.size
        r = round(70 * scale)
        x, y = (W - sw) // 2, top

        shadow = Image.new('L', (W, H), 0)
        ImageDraw.Draw(shadow).rounded_rectangle((x, y + 20, x + sw, y + sh + 20), radius=r, fill=170)
        bg.paste((0, 0, 0), (0, 0), shadow.filter(ImageFilter.GaussianBlur(40)))
        mask = Image.new('L', (sw, sh), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), radius=r, fill=255)
        bg.paste(screen, (x, y), mask)
        ImageDraw.Draw(bg).rounded_rectangle((x - 2, y - 2, x + sw + 1, y + sh + 1), radius=r + 2, outline=(70, 70, 78), width=5)
        path = os.path.join(OUT, f'{prefix}-{i}.png')
        bg.save(path)
        print(f'書き出し：{path}')

# iPhone Duo の、見出しを付けない画面そのままの形（外側＝閉じたとき、内側＝開いたとき）。その大きさで撮った画面に、上の時計の表示だけを足す
SCREENS = [
    ('ijilog-duo-outer-screen', 'duo-outer-raw', 1398, 2034),
    ('ijilog-duo-inner-screen', 'duo-inner-raw', 2007, 2853),
]
for prefix, raw_prefix, W, H in SCREENS:
    for i in range(1, len(CAPTIONS) + 1):
        raw = Image.open(os.path.join(RAW, f'{raw_prefix}{i}.png')).convert('RGB')
        sbh = H - raw.height
        img = Image.new('RGB', (W, H), BG)
        img.paste(status_bar(1290, 162).resize((W, sbh), Image.LANCZOS), (0, 0))
        img.paste(raw, (0, sbh))
        path = os.path.join(OUT, f'{prefix}-{i}.png')
        img.save(path)
        print(f'書き出し：{path}')
