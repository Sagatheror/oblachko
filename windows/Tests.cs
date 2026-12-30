using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;

// Separate entry point compiled only for tests, never included in the installer.
class Tests {
    static void Check(bool success,string reason) {
        if(!success) throw new Exception(reason);
    }
    static void Reject(Action operation) {
        try { operation(); }
        catch (InvalidDataException) { return; }
        throw new Exception("Invalid release accepted");
    }
    [STAThread]
    static int Main(string[] args) {
        var root=args[1];
        if(args[0]=="preview") {
            Application.EnableVisualStyles();
            using(var form=new Setup()) {
                form.Opacity=0;
                form.ShowInTaskbar=false;
                form.Show();
                Application.DoEvents();
                var folder=form.Controls.OfType<ComboBox>().Single();
                Console.WriteLine("Detected current project: "+String.Equals((string)folder.SelectedItem,args[2],StringComparison.OrdinalIgnoreCase));
                Check(form.Controls.OfType<Button>().All(b=>b.Enabled),"Setup disabled");
                using(var image=new System.Drawing.Bitmap(form.Width,form.Height)) {
                    form.DrawToBitmap(image,new System.Drawing.Rectangle(0,0,form.Width,form.Height));
                    image.Save(Path.Combine(root,"preview.png"));
                }
            }
            return 0;
        }
        var target=Path.Combine(root,"extension");
        var helper=Path.Combine(root,"Updater",Updater.Id(target));
        if(args[0]=="remove") { Updater.Unregister(helper); return 0; }
        if(args[0]=="register") {
            Updater.Register(target,root,args[2]);
            Console.WriteLine(Updater.Id(target));
            return 0;
        }
        var zip=File.ReadAllBytes(args[2]);
        var sums=File.ReadAllText(Path.Combine(Path.GetDirectoryName(args[2]),"SHA256SUMS.txt"));
        Updater.Verify(zip,sums,Path.GetFileName(args[2]));
        Reject(()=>Updater.Verify(new byte[5],sums,Path.GetFileName(args[2])));
        Reject(()=>Updater.VersionOf("1.0.0/../../test"));
        using(var stream=new MemoryStream()) {
            using(var archive=new ZipArchive(stream,ZipArchiveMode.Create,true)) archive.CreateEntry("extension/../bad.js");
            Reject(()=>Updater.Unpack(stream.ToArray(),Path.Combine(root,"bad")));
            Check(!File.Exists(Path.Combine(root,"bad.js")),"Path traversal");
        }
        var version=Updater.Unpack(zip,Path.Combine(root,"inspect"));
        Updater.Apply(target,zip,version,true);
        var manifest=Path.Combine(target,"manifest.json");
        var current=File.ReadAllText(manifest);
        var previous=current.Replace(version.ToString(),"1.0.0");
        File.WriteAllText(manifest,previous);
        var marker=Path.Combine(target,"untouched.txt");
        File.WriteAllText(marker,"keep");
        var field=Path.Combine(target,"page.js");
        File.WriteAllText(field,"previous");
        using(var handle=File.Open(manifest,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            bool failed=false;
            try { Updater.Apply(target,zip,version,false); } catch(IOException) { failed=true; }
            Check(failed && File.ReadAllText(field)=="previous" && File.ReadAllText(manifest)==previous,"Rollback failed");
        }
        Updater.Apply(target,zip,version,false);
        Check(File.ReadAllText(marker)=="keep" && File.ReadAllText(field)!="previous","Unexpected file replacement");
        Reject(()=>Updater.Apply(target,zip,version,false));
        if(Updater.CanRollback(target)) {
            // Exercise the real compiled installer including its bundled archive.
            var updater=Assembly.LoadFile(args[3]).GetType("Updater",true);
            updater.GetMethod("Rollback",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,new object[]{target});
            Check(Updater.Manifest(target)==Updater.Previous && Updater.Beta(target)==null,"Unexpected rollback version");
            Check(File.ReadAllText(marker)=="keep","Unrelated file changed");
            Reject(()=>Updater.Rollback(target));
            Updater.Apply(target,zip,version,false);
        }
        File.WriteAllText(manifest,current.Replace(version.ToString(),"3.0.0"));
        Reject(()=>Updater.Rollback(target));
        Reject(()=>Updater.Apply(target,zip,version,false));
        if(Updater.Beta(target)==null) {
            Reject(()=>Updater.Apply(target,zip,version,false,true));
            File.WriteAllText(manifest,File.ReadAllText(manifest).Insert(1,"\"version_name\":\"3.1.0 Beta 1\","));
            Reject(()=>Updater.Apply(target,zip,version,false));
            Check(!Updater.CanRestore(target,new Version("2.0.1")),"Old downgrade allowed");
            Updater.Apply(target,zip,version,false,true);
        } else {
            Reject(()=>Updater.Apply(target,zip,version,false,true));
            File.WriteAllText(manifest,current);
        }
        var profile=Directory.CreateDirectory(Path.Combine(root,"Default")).FullName;
        var settings=new System.Collections.Generic.Dictionary<string,object>();
        settings[Updater.Id(target)]=new {location=4,path=target};
        File.WriteAllText(Path.Combine(profile,"Secure Preferences"),Updater.Json.Serialize(new {extensions=new {settings=settings}}));
        Check(Setup.Detect(root).Single()==target,"Failed to detect existing installation");
        Console.WriteLine("Package, validation, rollback, profile detection and upgrade passed: "+version);
        return 0;
    }
}
