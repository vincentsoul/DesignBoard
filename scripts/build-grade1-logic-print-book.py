"""Make the A4 classroom book from the existing lesson data and story artwork."""
import argparse
import io
import json
from pathlib import Path

from PIL import Image, ImageOps
from docx import Document
from docx.enum.section import WD_SECTION_START
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]


def xml(parent, tag, **attrs):
    el = OxmlElement('w:' + tag)
    for key, value in attrs.items():
        el.set(qn('w:' + key), str(value))
    parent.append(el)
    return el


def build(output, assets, *, color=False):
    data = json.loads((ROOT / 'docs/grade1-logic-content.json').read_text())
    lessons = data['lessons']
    doc = Document()
    doc.core_properties.title = '一年级逻辑思维 森林探险'
    doc.core_properties.author = ''
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin, sec.right_margin = Cm(2.5), Cm(1.8)
    sec.top_margin, sec.bottom_margin = Cm(1.85), Cm(1.85)
    sec.footer_distance = Cm(0.85)
    sec.different_first_page_header_footer = True
    xml(doc.settings.element, 'mirrorMargins')

    for name, size, before, after in [
        ('Normal', 14, 0, 7), ('Title', 34, 0, 12),
        ('Heading 1', 24, 0, 14), ('Heading 2', 16, 12, 6),
    ]:
        style = doc.styles[name]
        style.font.name = 'Arial Unicode MS'
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor(0, 0, 0)
        fonts = style.element.get_or_add_rPr().rFonts
        fonts.set(qn('w:eastAsia'), 'Arial Unicode MS')
        for key in ('asciiTheme', 'hAnsiTheme', 'eastAsiaTheme'):
            fonts.attrib.pop(qn('w:' + key), None)
        fmt = style.paragraph_format
        fmt.space_before, fmt.space_after = Pt(before), Pt(after)
        fmt.line_spacing = 1.16
    for el in doc.styles.element.xpath('.//w:pBdr'):
        el.getparent().remove(el)
    footer = sec.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    footer.add_run('森林探险    ').font.size = Pt(10)
    xml(footer._p, 'fldSimple', instr='PAGE')

    def p(text='', size=None, before=0, after=None):
        para = doc.add_paragraph()
        para.paragraph_format.space_before = Pt(before)
        if after is not None:
            para.paragraph_format.space_after = Pt(after)
        run = para.add_run(text)
        if size:
            run.font.size = Pt(size)
        return para

    def page(label, title, *, chapter=False):
        if chapter:
            section = doc.add_section(WD_SECTION_START.NEW_PAGE)
            section.different_first_page_header_footer = False
            # The section break occupies its own paragraph at the end of the previous page.
            break_format = doc.paragraphs[-1].paragraph_format
            break_format.space_before = break_format.space_after = Pt(0)
            break_format.line_spacing = Pt(1)
        marker = p(label, 14 if chapter else 11, after=7)
        marker.runs[0].bold = chapter
        if color:
            marker.runs[0].font.color.rgb = RGBColor(0x31, 0x7F, 0x75)
        marker.paragraph_format.page_break_before = not chapter
        marker.paragraph_format.keep_with_next = True
        heading = doc.add_heading(title, 1)
        if chapter:
            heading.runs[0].font.size = Pt(28)

    def h(title):
        doc.add_heading(title, 2)

    def pic(name, width=16.3, *, source=None, max_height=None):
        stream = io.BytesIO()
        source = source or assets / (name + '.png')
        if max_height:
            with Image.open(source) as im:
                width = min(width, max_height * im.width / im.height)
        if color:
            stream.write(source.read_bytes())
        else:
            with Image.open(source) as im:
                ImageOps.grayscale(im).save(stream, 'PNG')
        stream.seek(0)
        para = p(after=8)
        para.alignment = WD_ALIGN_PARAGRAPH.CENTER
        shape = para.add_run().add_picture(stream, width=Cm(width))
        shape._inline.docPr.set('descr', name)

    def ruled(count, height=25):
        for _ in range(count):
            para = p('\u00a0', 9, after=5)
            para.paragraph_format.line_spacing = Pt(height)
            borders = xml(para._p.get_or_add_pPr(), 'pBdr')
            xml(borders, 'bottom', val='single', sz=4, space=0, color='A5A5A5')
            xml(borders, 'between', val='single', sz=4, space=0, color='A5A5A5')

    def grid(rows, second=False):
        width = 1.42
        vals = [r + [''] + r if second else r for r in rows]
        count = len(vals[0])
        table = doc.add_table(rows=3, cols=count)
        table.autofit = False
        for k, col in enumerate(table.columns):
            col.width = Cm(1 if k == 3 else width)
        table_width = table._tbl.tblPr.find(qn('w:tblW'))
        table_width.set(qn('w:type'), 'dxa')
        table_width.set(qn('w:w'), str(round((6 * width + 1 if second else 3 * width) * 567)))
        for y, row in enumerate(vals):
            table.rows[y].height = Cm(width)
            xml(table.rows[y]._tr.get_or_add_trPr(), 'cantSplit')
            for x, val in enumerate(row):
                cell = table.cell(y, x)
                cell.width = Cm(1 if x == 3 else width)
                cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
                pp = cell.paragraphs[0]
                pp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                pp.paragraph_format.space_after = Pt(0)
                pp.add_run(str(val)).font.size = Pt(17)
                borders = xml(cell._tc.get_or_add_tcPr(), 'tcBorders')
                for edge in ('top', 'left', 'bottom', 'right'):
                    xml(borders, edge, val='nil' if x == 3 else 'single',
                        sz=8, color='D9D9D9')

    grids = {
        1: [[2, '', 1], [1, 2, ''], ['', 1, 2]],
        3: [[1, '', ''], ['', 1, 2], [2, '', 1]],
        5: [[1, '', ''], ['', '', ''], ['', '', '']],
    }

    def question(i, lesson, n):
        level, prompt = lesson['qs'][n - 1]
        if level == '挑战':
            level = '挑战选做'
        h(f'{n}  {level}')
        if lesson['title'] == '九宫格推理' and n in grids:
            p(prompt.split('\n')[0])
            grid(grids[n], second=n == 5)
        else:
            p(prompt)
            ruled(3 if n == 5 else 2)

    p('小学一年级', 15, before=16, after=10)
    doc.add_heading('一年级逻辑思维\n森林探险', 0)
    pic('三个伙伴走向森林游园会', source=ROOT / 'docs/assets/grade1-forest-cover.png',
        max_height=8)
    h('游园会的探险地图')
    p('「游园会开场啦！」米米、点点和慢慢出发了。先去工坊接花边：圆和三角，该怎样接下去？')
    p('沿着花灯小路，数数灯和路段。再给小火车选好加减号，去森林小店试着付钱、找零。')
    p('果子拿了又放，怎样找回原来的数量？图形里藏着什么数字？最后去纸艺工坊，猜猜对折的纸展开会变成什么样。')
    p('找找小火车和纸鸟，再和伙伴一起换角度、比办法、查理由吧！')
    p('姓名 ____________________    班级 ____________________', 15, before=16)
    p('原创配套教材', 11, before=8)

    page('开始探险', '目录', chapter=True)
    for i, lesson in enumerate(lessons):
        row = p(f'第 {i+1} 讲  {lesson["title"]}\t{3 + i*10}', 14, after=9)
        row.paragraph_format.tab_stops.add_tab_stop(Cm(16.3), WD_TAB_ALIGNMENT.RIGHT)
    row = p('教师备注与参考资料\t73', 14)
    row.paragraph_format.tab_stops.add_tab_stop(Cm(16.3), WD_TAB_ALIGNMENT.RIGHT)
    p('每讲后附儿童答案与解释，教师说明另页标注。', 12, before=12)

    for i, lesson in enumerate(lessons):
        label = f'第 {i+1} 讲'
        page(label + '  故事与方法', lesson['title'], chapter=True)
        story_art = ROOT / 'docs/assets/grade1-forest-scenes' / f'scene-{i+1}.png'
        if lesson['title'] == '找规律':
            story_art = ROOT / 'docs/assets/grade1-forest-scenes/scene-7.png'
        pic(f'scene-{i+1}', source=story_art if story_art.exists() else None)
        p(lesson['dialogue'], after=11)
        h('今天的任务')
        p(lesson['mission'])
        h('先玩一玩再发现')
        p(lesson['explain'])
        h('我的思考路线')
        for n, step in enumerate(lesson['steps'], 1):
            p(f'{n}  {step}', after=4)

        page(label, lesson['title'] + '  示范与跟练')
        if lesson['title'] == '找规律':
            p('○ ○ △   ／   ○ ○ △   ／   ○ ○（ ）', 24, after=16)
            p('每一组：两个圆，一个三角。', 16, after=12)
        else:
            pic(f'diagram-{i+1}')
        h('跟着想一想')
        p(lesson['example'])
        h('换你来')
        p(lesson['follow'].removeprefix('换你来：'))
        ruled(3)
        h('说说我的办法')
        p(lesson['reflection'])
        ruled(2)

        for group in range(2):
            page(label, lesson['title'] + '  基础巩固' + ('一' if group == 0 else '二'))
            encouragement = '我能做到了' if group == 0 else '再试一次更熟练'
            p(encouragement + '。每次做 4 题，可以摆、画、说。', 13)
            for n in range(group * 4, group * 4 + 4):
                h(f'基础 {n+1}')
                p(lesson['basics'][n][0])
                ruled(1, height=28)
            h('看看我的进步')
            p(lesson['basic_feedback'][group], 12)
            p('我可以：□ 自己完成  □ 借助学具完成  □ 再试一次', 12)

        page(label, lesson['title'] + '  综合练习上')
        p('老师可以读题。先摆一摆或画一画，再说说理由。', 12)
        for n in (1, 2, 3):
            question(i, lesson, n)

        page(label, lesson['title'] + '  综合练习下')
        for n in (4, 5):
            question(i, lesson, n)
        h('动手活动')
        p(lesson['game'])

        page(label + '  答案与解释', lesson['title'] + '  基础巩固解析')
        p('先尝试，再核对。做法不同也可以，关键是符合题目条件并能解释。', 12)
        for n, (_, answer) in enumerate(lesson['basics'], 1):
            para = p(f'基础 {n}', 14, before=8, after=4)
            para.runs[0].bold = True
            para.paragraph_format.keep_with_next = True
            p(answer, 13)

        page(label + '  答案与解释', lesson['title'] + '  跟练与综合解析')
        h('换你来')
        p(lesson['followanswer'], 13)
        for n, answer in enumerate(lesson['ans'], 1):
            h(f'综合 {n}' + ('  挑战选做' if n == 5 else ''))
            p(answer, 13)


        page(label + '  答案与解释', lesson['title'] + '  看图想一想')
        p(lesson['child_visual'], 18, after=16)
        for title, answer in zip(['换个角度看', '换个办法试', '比一比再检查'], lesson['child_review']):
            h(title)
            p(answer, 15, after=14)
        h('我的发现')
        p('指着图，说说你学会了什么。也可以画下来。', 14)
        ruled(2)

        page(label + '  供老师阅读', lesson['title'] + '  教学说明')
        for title, answer in lesson['chapter_discussion_answers']:
            para = p(title, 13, before=8, after=4)
            para.runs[0].bold = True
            para.paragraph_format.keep_with_next = True
            para = p(answer, 11, after=5)
            para.paragraph_format.line_spacing = 1.1
        para = p('备课与观察', 13, before=8, after=4)
        para.runs[0].bold = True
        p(lesson['teaching']['pitfall'], 11)
        p(lesson['basic_praise'], 11)

    page('教师参考', '教师备注与参考资料')
    h('怎样用这本书')
    p('每讲先完成基础，再选一道题换角度：比较两种方法、改变一个条件，或听懂同伴的理由。不强求每题多解；不同答案也必须符合题目条件。', 12)
    p('每讲建议 35 分钟：故事与回顾 3 分钟，动手探索 8 分钟，例题与跟练 8 分钟，分层练习 10 分钟，交流与课末检查 6 分钟。时间可按孩子表现调整。', 12)
    p('每讲六页学习练习，后附三页儿童答案与回顾、一页教师说明。基础题分次各做 4 题；再按表现选综合题，挑战题选做。允许摆、画、说，不必全做完。', 12)
    p('先观察数数、比较多少和实物加减。遇到困难就减小数量。小括号、分的换算、两位数密码不作共同要求；半数问题只在会等分后选做。', 12)
    h('参考资料')
    p('本书为原创配套教材，教学组织参考以下公开资料。', 12)
    for n, ref in enumerate(data['references'], 1):
        para = p(f'{n}  {ref["title"]}', 11, before=5, after=2)
        para.runs[0].bold = True
        para = p(ref['url'], 9, after=3)
        para.paragraph_format.line_spacing = 1
    p('本书非学而思官方教材。', 10, after=0)
    output.parent.mkdir(parents=True, exist_ok=True)
    doc.save(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets', type=Path, default=ROOT / 'outputs/grade1-logic-story/assets')
    parser.add_argument('--color', action='store_true', help='Use the original color illustrations.')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    filename = '一年级逻辑思维森林探险彩色印刷版.docx' if args.color else '一年级逻辑思维森林探险印刷版.docx'
    build(args.output or ROOT / 'outputs/grade1-book' / filename, args.assets, color=args.color)
