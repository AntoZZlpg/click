from PIL import Image, ImageFilter, ImageOps
import sys, pathlib
src=pathlib.Path(sys.argv[1]); out=pathlib.Path(sys.argv[2]); out.mkdir(exist_ok=True)
W,H=360,480
def fill(im):  # cover-crop to 3:4
    return ImageOps.fit(im,(W,H),Image.LANCZOS,centering=(0.5,0.5))
def contain(im, y=None):  # fit width, blurred backdrop
    bg=ImageOps.fit(im,(W,H),Image.LANCZOS).filter(ImageFilter.GaussianBlur(22))
    bg=Image.blend(bg,Image.new('RGB',(W,H),(0,0,0)),0.25)
    fg=im.resize((W,int(im.height*W/im.width)),Image.LANCZOS)
    bg.paste(fg,(0,(H-fg.height)//2 if y is None else y)); return bg
def pad_white(im):
    c=Image.new('RGB',(W,H),im.getpixel((2,2))); fg=im.resize((W,W),Image.LANCZOS); c.paste(fg,(0,(H-W)//2+20)); return c
o=lambda n: Image.open(src/n).convert('RGB')
def crop(im,top=0,bottom=0): w,h=im.size; return im.crop((0,int(h*top),w,int(h*(1-bottom))))
res={
 'fallguys': fill(o('fallguys.jpg')),
 'galaxy': fill(crop(o('galaxy.jpg'),0.0,0.0)),
 'kirby-rtdl': fill(crop(o('kirby-box.jpg'),0.125,0.0)),
 'mpr': fill(crop(o('mpr.jpg'),0.115,0.0)),
 'mvdk': fill(o('mvdk-icon.jpg')),
 'smrpg': pad_white(o('smrpg.png')),
}
# Into the Breach: mech region fills the cover, original title strip on top
itb=o('itb.png'); iw,ih=itb.size
bgi=ImageOps.fit(itb.crop((int(iw*0.42),int(ih*0.32),iw,ih)),(W,H),Image.LANCZOS,centering=(0.6,0.5))
title=itb.crop((int(iw*0.2),int(ih*0.12),int(iw*0.8),int(ih*0.32))); tw=W-30
title=title.resize((tw,int(title.height*tw/title.width)),Image.LANCZOS)
g2=Image.new('L',(1,H)); [g2.putpixel((0,y),int(max(0,1-y/(H*0.35))*170)) for y in range(H)]
bgi=Image.composite(Image.new('RGB',(W,H),(20,14,40)),bgi,g2.resize((W,H)))
m=Image.new('L',title.size,0); mp=m.load(); tp=title.load()
for x in range(title.width):
  for y in range(title.height):
    r,g,b=tp[x,y]; mp[x,y]=min(255,max(0,(max(r,g,b)-120)*3))
bgi.paste(title,(15,26),m); res['itb']=bgi
# Minecraft: key art cropped to 3:4 + official logo at the bottom
art=ImageOps.fit(o('minecraft-art.png'),(W,H),Image.LANCZOS,centering=(0.5,0.3))
logo=Image.open(src/'minecraft-logo.png').convert('RGBA'); lw=W-40; logo=logo.resize((lw,int(logo.height*lw/logo.width)),Image.LANCZOS)
# logo has black background: make it transparent by luminance key
px=logo.load()
for x in range(logo.width):
  for y in range(logo.height):
    r,g,b,a=px[x,y]
    if r<18 and g<18 and b<18: px[x,y]=(0,0,0,0)
grad=Image.new('L',(1,H)); [grad.putpixel((0,y),int(max(0,(y-H*0.6)/(H*0.4))*200)) for y in range(H)]
art=Image.composite(Image.new('RGB',(W,H),(0,0,0)),art,grad.resize((W,H)))
art.paste(logo,(20,H-logo.height-28),logo); res['minecraft']=art
for k,im in res.items(): im.save(out/f'{k}.webp','WEBP',quality=80); print(k,(out/f'{k}.webp').stat().st_size)
sheet=Image.new('RGB',(W*8+70,H),'white')
for i,k in enumerate(res): sheet.paste(res[k],(i*(W+10),0))
sheet.save(out.parent/'c8final.png')
