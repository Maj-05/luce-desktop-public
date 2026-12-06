using System;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;
public class LuceRegion : Form {
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("dwmapi.dll")] public static extern int DwmFlush();
  public static Rectangle ClipSelection(Point a,Point b,Rectangle client){
    return Rectangle.Intersect(client,Rectangle.FromLTRB(Math.Min(a.X,b.X),Math.Min(a.Y,b.Y),Math.Max(a.X,b.X),Math.Max(a.Y,b.Y)));
  }
  [STAThread]
  public static int Main(string[] args){
    try{
      if(args.Length==1 && args[0]=="--self-test"){
        Rectangle clipped=ClipSelection(new Point(130,90),new Point(-8,-2),new Rectangle(0,0,100,80));
        return clipped.Equals(new Rectangle(0,0,100,80))?0:4;
      }
      if(args.Length!=0 || SetThreadDpiAwarenessContext(new IntPtr(-4))==IntPtr.Zero)return 2;
      Rectangle r;
      using(var form=new LuceRegion()){Application.Run(form);r=form.Result;}
      if(r.Width<=0||r.Height<=0)return 0;
      if((long)r.Width*r.Height>4000000)return 3;
      if(DwmFlush()!=0)return 2;
      using(var bitmap=new Bitmap(r.Width,r.Height)){
        using(var graphics=Graphics.FromImage(bitmap))graphics.CopyFromScreen(r.Location,Point.Empty,r.Size);
        using(var stream=new System.IO.MemoryStream()){
          bitmap.Save(stream,System.Drawing.Imaging.ImageFormat.Png);
          if(stream.Length>4194304)return 3;
          Console.Write(Convert.ToBase64String(stream.ToArray()));
        }
      }
      return 0;
    }catch{return 2;}
  }
  Point anchor; Rectangle selection; bool dragging;
  public Rectangle Result { get; private set; }
  public LuceRegion() {
    StartPosition=FormStartPosition.Manual; FormBorderStyle=FormBorderStyle.None;
    AutoScaleMode=AutoScaleMode.None; Bounds=SystemInformation.VirtualScreen; TopMost=true;
    ShowInTaskbar=false; BackColor=Color.Black; Opacity=.28; DoubleBuffered=true; Cursor=Cursors.Cross;
    KeyPreview=true;
  }
  protected override void OnKeyDown(KeyEventArgs e){if(e.KeyCode==Keys.Escape) Close();base.OnKeyDown(e);}
  protected override void OnMouseDown(MouseEventArgs e){
    if(e.Button!=MouseButtons.Left){Close();return;}
    anchor=e.Location;dragging=true;Capture=true;
  }
  Rectangle box(Point end){return Rectangle.FromLTRB(Math.Min(anchor.X,end.X),Math.Min(anchor.Y,end.Y),Math.Max(anchor.X,end.X),Math.Max(anchor.Y,end.Y));}
  protected override void OnMouseMove(MouseEventArgs e){if(dragging){selection=box(e.Location);Invalidate();}}
  protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);if(dragging)e.Graphics.DrawRectangle(Pens.White,selection);}
  protected override void OnMouseUp(MouseEventArgs e){
    if(!dragging)return;
    selection=ClipSelection(anchor,e.Location,ClientRectangle);
    Result=new Rectangle(PointToScreen(selection.Location),selection.Size);Close();
  }
}
