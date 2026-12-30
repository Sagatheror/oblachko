using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

// .NET Framework 4.7.2+, no background service. The browser starts a new
// process for each message. Neither a URL nor a path is accepted over stdin.
internal static class Updater {
    internal const string Name = "Облачко • Наценка";
    internal const string Prefix = "ru.oblachko.update.";
    internal const string RegistryRoot = @"Software\Google\Chrome\NativeMessagingHosts\";
    internal static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Oblachko");
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer {MaxJsonLength=32*1024*1024};
    internal static readonly Encoding Utf8 = new UTF8Encoding(false, true);

    internal static string Id(string path) {
        // Chromium derives unpacked extension IDs from the absolute Windows path.
        string full = Path.GetFullPath(path).TrimEnd('\\');
        if (full.Length > 1 && full[1]==':') full = char.ToUpperInvariant(full[0])+full.Substring(1);
        using (var sha=SHA256.Create()) {
            string hex=BitConverter.ToString(sha.ComputeHash(Encoding.Unicode.GetBytes(full)),0,16).Replace("-","");
            return new string(hex.Select(c=>(char)('a'+Convert.ToInt32(c.ToString(),16))).ToArray());
        }
    }
    internal static Version VersionOf(string value) {
        if (value==null || !Regex.IsMatch(value,@"\A(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}\z"))
            throw new InvalidDataException("Неверный номер версии.");
        var result=new Version(value);
        if (result.Major>65535 || result.Minor>65535 || result.Build>65535 || result.ToString()!=value)
            throw new InvalidDataException("Неверный номер версии.");
        return result;
    }
    internal static Version Manifest(string folder) {
        var text=File.ReadAllText(Path.Combine(folder,"manifest.json"),Utf8);
        var manifest=Json.Deserialize<Dictionary<string,object>>(text);
        if ((string)manifest["name"]!=Name || (int)manifest["manifest_version"]!=3 ||
            manifest.ContainsKey("key") || !File.Exists(Path.Combine(folder,"worker.js")) ||
            !File.Exists(Path.Combine(folder,"page.js")))
            throw new InvalidDataException("Проверьте папку расширения «Облачко».");
        return VersionOf((string)manifest["version"]);
    }
    internal static void CheckFolder(string folder) {
        if (String.IsNullOrEmpty(folder) || !Regex.IsMatch(folder,@"\A[A-Za-z]:\\.+") ||
            Path.GetFullPath(folder).TrimEnd('\\')!=folder)
            throw new InvalidDataException("Выберите локальную папку расширения.");
        for(var dir=new DirectoryInfo(folder);dir!=null;dir=dir.Parent)
            if(dir.Exists && (dir.Attributes & FileAttributes.ReparsePoint)!=0)
                throw new InvalidDataException("Папка находится внутри ссылки. Выберите обычную папку.");
    }
    // Release assets come only from this repository. Follow GitHub's HTTPS
    // asset redirects explicitly and bound both network and decompressed sizes.
    static byte[] Download(string file, int maximum) {
        Uri url=new Uri("https://github.com/Sagatheror/oblachko/releases/download/"+file+"?download=1");
        for(int i=0;i<4;i++) {
            var req=(HttpWebRequest)WebRequest.Create(url);
            req.UserAgent="Oblachko-Windows/1";
            req.AllowAutoRedirect=false;
            req.Timeout=req.ReadWriteTimeout=20000;
            using(var response=(HttpWebResponse)req.GetResponse()) {
                if ((int)response.StatusCode>=300 && (int)response.StatusCode<400) {
                    url=new Uri(url,response.Headers["Location"]);
                    if(url.Scheme!="https" || !url.IsDefaultPort || url.UserInfo!="" ||
                        (url.Host!="release-assets.githubusercontent.com" && url.Host!="objects.githubusercontent.com"))
                        throw new InvalidDataException("Неожиданный адрес скачивания.");
                    continue;
                }
                if(response.StatusCode!=HttpStatusCode.OK || response.ContentLength>maximum)
                    throw new InvalidDataException("Не удалось получить файл выпуска.");
                using(var stream=response.GetResponseStream()) return ReadLimited(stream,maximum);
            }
        }
        throw new InvalidDataException("Не удалось открыть выпуск GitHub.");
    }
    static byte[] ReadLimited(Stream stream,int maximum) {
        using(var bytes=new MemoryStream()) {
            var buffer=new byte[16384];
            int n;
            while((n=stream.Read(buffer,0,buffer.Length))>0) {
                if(bytes.Length+n>maximum) throw new InvalidDataException("Слишком большой файл выпуска.");
                bytes.Write(buffer,0,n);
            }
            return bytes.ToArray();
        }
    }
    internal static void Verify(byte[] zip,string checksums,string name) {
        using(var sha=SHA256.Create()) {
            string hash=BitConverter.ToString(sha.ComputeHash(zip)).Replace("-","").ToLowerInvariant();
            if(!checksums.Split('\n').Any(line=>line.TrimEnd('\r')==hash+"  "+name))
                throw new InvalidDataException("Контрольная сумма архива не совпала. Установка отменена.");
        }
    }
    internal static byte[] Release(Version version) {
        var prefix="v"+version+"/";
        var name="oblachko-"+version+".zip";
        var sums=Utf8.GetString(Download(prefix+"SHA256SUMS.txt",4096));
        var zip=Download(prefix+name,8*1024*1024);
        Verify(zip,sums,name);
        return zip;
    }
    internal static Version Unpack(byte[] zip,string staging) {
        Directory.CreateDirectory(staging);
        int remaining=16*1024*1024;
        using(var archive=new ZipArchive(new MemoryStream(zip),ZipArchiveMode.Read)) {
            if(archive.Entries.Count>200) throw new InvalidDataException("Слишком много файлов.");
            foreach(var entry in archive.Entries) {
                var name=entry.FullName.Replace('\\','/');
                if(name=="extension/" || name=="start.html" || name=="README.md") continue;
                if(!Regex.IsMatch(name,@"\Aextension/(?:manifest\.json|[A-Za-z0-9_-]+\.(?:js|css|html|png))\z") ||
                    entry.Length>remaining) throw new InvalidDataException("Неожиданное содержимое архива.");
                using(var input=entry.Open())
                using(var output=new FileStream(Path.Combine(staging,name.Substring(10)),FileMode.CreateNew)) {
                    byte[] data=ReadLimited(input,remaining);
                    remaining-=data.Length;
                    output.Write(data,0,data.Length);
                }
            }
        }
        foreach(string name in new[]{"core.js","memory.js","popup.html","updates.html","updates.js","releases.js","team.html","connection.js","sync.js","cloud128.png"})
            if(!File.Exists(Path.Combine(staging,name))) throw new InvalidDataException("В архиве отсутствует "+name);
        return Manifest(staging);
    }
    internal static string Beta(string folder) {
        var json=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(folder,"manifest.json"),Utf8));
        object name;
        if(!json.TryGetValue("version_name",out name)) return null;
        if(!(name is string) || !Regex.IsMatch((string)name,@"\A\d+\.\d+\.\d+ Beta [1-9]\d*\z"))
            throw new InvalidDataException("Неизвестный канал выпуска.");
        return (string)name;
    }
    internal static bool CanRestore(string folder,Version version) {
        return version>=new Version("2.0.2") && Beta(folder)!=null && Manifest(folder)>version;
    }
    internal static readonly Version Previous=new Version("2.0.2");
    internal static bool CanRollback(string folder) {
        var current=Manifest(folder);
        return (current==new Version("2.1.0") || current==new Version("2.1.1")) && Beta(folder)==null;
    }
    // Both the installer and the host use the same pinned, offline payload.
    // Callers cannot supply a path, archive, or arbitrary downgrade target.
    internal static void Rollback(string folder) {
        if(!CanRollback(folder)) throw new InvalidDataException("Возврат на 2.0.2 доступен с 2.1.0 и 2.1.1.");
        using(var stream=typeof(Updater).Assembly.GetManifestResourceStream("previous.zip")) {
            if(stream==null) throw new InvalidDataException("Скачайте установщик 2.1.1 для возврата.");
            var zip=ReadLimited(stream,8*1024*1024);
            Verify(zip,"9b3bb2883439c3c5b61f41c9367c7bd4d08bf598e933c2ec1129b1e238d4e0e9  previous.zip","previous.zip");
            ApplyChecked(folder,zip,Previous,false,false,true);
        }
    }
    internal static void Apply(string target,byte[] zip,Version expected,bool setup,bool restore=false) {
        ApplyChecked(target,zip,expected,setup,restore,false);
    }
    static void ApplyChecked(string target,byte[] zip,Version expected,bool setup,bool restore,bool rollback) {
        CheckFolder(target);
        var parent=Path.GetDirectoryName(target);
        Directory.CreateDirectory(parent);
        var work=Path.Combine(parent,".oblachko-"+Guid.NewGuid().ToString("N"));
        var staging=Path.Combine(work,"new");
        var backup=Path.Combine(work,"previous");
        bool cleanup=true;
        try {
            var version=Unpack(zip,staging);
            if(version!=expected) throw new InvalidDataException("Версия архива отличается от заявленной.");
            if(!Directory.Exists(target) || !Directory.EnumerateFileSystemEntries(target).Any()) {
                if(!setup) throw new InvalidDataException("Папка расширения пуста. Запустите установщик.");
                if(Directory.Exists(target)) Directory.Delete(target);
                Directory.Move(staging,target);
                return;
            }
            var current=Manifest(target);
            if(rollback) {
                if(!CanRollback(target) || version!=Previous || Beta(staging)!=null) throw new InvalidDataException("Проверьте версию для возврата.");
            } else if(restore) {
                if(!CanRestore(target,version) || Beta(staging)!=null) throw new InvalidDataException("Разрешён только возврат с беты на стабильную версию.");
            } else if(version<current || (!setup && version==current)) throw new InvalidDataException("Версия на диске уже такая же или новее.");
            Directory.CreateDirectory(backup);
            var changed=new Stack<string>();
            try {
                // Commit the manifest last. Never replace the directory itself
                // or remove unrelated files from an existing installation.
                foreach(string src in Directory.GetFiles(staging).OrderBy(f=>Path.GetFileName(f)=="manifest.json")) {
                    var name=Path.GetFileName(src);
                    var dest=Path.Combine(target,name);
                    if(File.Exists(dest)) {
                        if((File.GetAttributes(dest)&FileAttributes.ReparsePoint)!=0)
                            throw new IOException("Файл расширения является ссылкой.");
                        File.Replace(src,dest,Path.Combine(backup,name));
                    } else File.Move(src,dest);
                    changed.Push(name);
                }
                if(Manifest(target)!=version) throw new InvalidDataException("Не удалось проверить результат.");
            } catch {
                while(changed.Count>0) {
                    var name=changed.Pop();
                    var dest=Path.Combine(target,name);
                    var old=Path.Combine(backup,name);
                    try {
                        if(File.Exists(old)) File.Replace(old,dest,null);
                        else File.Delete(dest);
                    } catch { cleanup=false; }
                }
                if(!cleanup) throw new IOException("Не удалось вернуть часть файлов. Резервная копия: "+backup);
                throw;
            }
        } finally {
            if(cleanup && Directory.Exists(work)) try { Directory.Delete(work,true); } catch(IOException) {}
        }
    }
    internal static string Register(string folder,string home,string exe) {
        CheckFolder(folder);
        Manifest(folder);
        var id=Id(folder);
        var name=Prefix+id;
        var dir=Path.Combine(home,"Updater",id);
        CheckFolder(dir);
        Directory.CreateDirectory(dir);
        string program=Path.Combine(dir,"Oblachko.exe");
        if(!String.Equals(program,exe,StringComparison.OrdinalIgnoreCase)) File.Copy(exe,program,true);
        File.WriteAllText(Path.Combine(dir,"folder.txt"),folder,Utf8);
        var manifest=Path.Combine(dir,"host.json");
        File.WriteAllText(manifest,Json.Serialize(new {
            name=name,description="Облачко: обновление из GitHub",path=program,type="stdio",
            allowed_origins=new[]{"chrome-extension://"+id+"/"}
        }),Utf8);
        using(var key=Registry.CurrentUser.CreateSubKey(RegistryRoot+name)) key.SetValue("",manifest);
        return dir;
    }
    internal static void Unregister(string dir) {
        var id=Path.GetFileName(dir);
        if(!Regex.IsMatch(id,"^[a-p]{32}$")) throw new InvalidDataException("Неизвестная папка.");
        string key=RegistryRoot+Prefix+id;
        using(var k=Registry.CurrentUser.OpenSubKey(key)) {
            if(k!=null && (string)k.GetValue("")!=Path.Combine(dir,"host.json")) throw new IOException("Путь к помощнику изменился.");
        }
        Registry.CurrentUser.DeleteSubKey(key,false);
        foreach(var file in new[]{"host.json","folder.txt","Oblachko.exe"}) File.Delete(Path.Combine(dir,file));
        if(!Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir);
    }
    static object Respond(string origin) {
        var dir=AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string folder=File.ReadAllText(Path.Combine(dir,"folder.txt"),Utf8);
        CheckFolder(folder);
        string id=Id(folder);
        if(Path.GetFileName(dir)!=id || origin!="chrome-extension://"+id+"/")
            throw new InvalidOperationException("Проверьте папку в установщике.");
        var input=new BinaryReader(Console.OpenStandardInput());
        int length=input.ReadInt32();
        if(length<=0 || length>512) throw new InvalidDataException("Некорректный запрос.");
        var buffer=input.ReadBytes(length);
        if(buffer.Length!=length) throw new InvalidDataException("Неполный запрос.");
        var message=Json.Deserialize<Dictionary<string,string>>(Utf8.GetString(buffer));
        if(message["op"]=="status") return new {ok=true,version=Manifest(folder).ToString(),restore=true,
            rollback=CanRollback(folder)?Previous.ToString():null};
        if(message["op"]=="rollback" && message["version"]==Previous.ToString()) {
            using(var gate=Lock(folder)) Rollback(folder);
            return new {ok=true,version=Previous.ToString()};
        }
        bool restore=message["op"]=="restore";
        if(!restore && message["op"]!="install") throw new InvalidDataException("Неизвестный запрос.");
        var version=VersionOf(message["version"]);
        using(var gate=Lock(folder)) {
            if(restore ? !CanRestore(folder,version) : version<=Manifest(folder)) throw new InvalidDataException("Проверьте версию ещё раз.");
            Apply(folder,Release(version),version,false,restore);
        }
        return new {ok=true,version=version.ToString()};
    }
    internal static System.Threading.Mutex Lock(string folder) {
        bool created;
        var gate=new System.Threading.Mutex(true,@"Local\OblachkoUpdate-"+Id(folder),out created);
        if(!created) { gate.Dispose(); throw new IOException("Обновление уже выполняется."); }
        return gate;
    }
    internal static string Explain(Exception e) {
        if(e is WebException) return "Не удалось скачать выпуск с GitHub. Проверьте подключение и повторите.";
        if(e is UnauthorizedAccessException) return "Нет доступа для записи в папку. Закройте открытые файлы или выберите другую папку.";
        return e.Message;
    }
    internal static void Host(string origin) {
        object result;
        try { result=Respond(origin); }
        catch(Exception e) { result=new {ok=false,error=Explain(e)}; }
        byte[] response=Utf8.GetBytes(Json.Serialize(result));
        using(var output=new BinaryWriter(Console.OpenStandardOutput())) {
            output.Write(response.Length);
            output.Write(response);
        }
    }
}
