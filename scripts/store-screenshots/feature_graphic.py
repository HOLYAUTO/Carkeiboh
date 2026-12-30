"""Google Play のフィーチャーグラフィック（1024×500）を作る（docs/store/screenshots.md）。
ロゴ（assets/icon.png）・ひとこと・ストア用スクリーンショット 1 枚目のホームの画面を並べる。
使い方：python3 feature_graphic.py <リポジトリの場所> <スクリーンショットのフォルダ> <M PLUS 2 のフォントのフォルダ>
スクリーンショットのフォルダの ijilog-1.png を読み、同じフォルダに play-feature-graphic.png を書き出す
"""
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT, SHOTS, FONTS = sys.argv[1:4]
W, H = 1024, 500

bg = Image.new('RGB', (W, H), (12, 12, 15))
glow = Image.new('L', (W, H), 0)
ImageDraw.Draw(glow).ellipse((520, -260, 1320, 640), fill=150)
bg.paste(Image.new('RGB', (W, H), (160, 12, 22)), (0, 0), glow.filter(ImageFilter.GaussianBlur(130)))

# ロゴは黒地なので、明るい方を取る形で重ねる（黒地が背景に溶ける）
logo = Image.open(os.path.join(ROOT, 'assets/icon.png')).convert('RGB').crop((90, 170, 940, 860)).resize((300, 244), Image.LANCZOS)
bg.paste(ImageChops.lighter(bg.crop((60, 40, 360, 284)), logo), (60, 40))

# ひとことは App Store のサブタイトル（store.config.json）とそろえる
d = ImageDraw.Draw(bg)
d.text((64, 318), 'クルマの家計簿', font=ImageFont.truetype(os.path.join(FONTS, '800ExtraBold/MPLUS2_800ExtraBold.ttf'), 58), fill='white')
d.text((66, 400), 'オイル交換の目安と維持費を、ひと目で', font=ImageFont.truetype(os.path.join(FONTS, '500Medium/MPLUS2_500Medium.ttf'), 25), fill=(205, 205, 210))

# 右：スクリーンショット 1 枚目の画面の部分（compose.py の置き場所：x=150〜1139、y=625〜）を、下にはみ出す形で置く
shot = Image.open(os.path.join(SHOTS, 'ijilog-1.png')).convert('RGB')
phone = shot.crop((148, 623, 1141, 623 + 1560))
pw = 292
phone = phone.resize((pw, round(phone.height * pw / phone.width)), Image.LANCZOS)
x, y = 640, 54
shadow = Image.new('L', (W, H), 0)
ImageDraw.Draw(shadow).rounded_rectangle((x, y + 10, x + pw, y + phone.height + 10), radius=22, fill=180)
bg.paste((0, 0, 0), (0, 0), shadow.filter(ImageFilter.GaussianBlur(16)))
mask = Image.new('L', phone.size, 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, pw - 1, phone.height + 40), radius=22, fill=255)
bg.paste(phone, (x, y), mask)

out = os.path.join(SHOTS, 'play-feature-graphic.png')
bg.save(out)  # Google Play は透過なしの PNG か JPEG（24 ビット）
print(f'書き出し：{out}')
