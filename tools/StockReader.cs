// Windows x64, Wine or native Linux x64. Uses the owner's matching Stage Tour installation.
// All paths inside the installation are fixed. Files are held read-only throughout.
using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Security.Cryptography;
using System.Runtime.InteropServices;

internal static class StockReader {
    const string Reader = "AssetLoading.dll", Fmod = "fmodstudio.dll";
    const int Magic = 0x63705453, Version = 26101901;
    const int MiB = 1024 * 1024;
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
    [DllImport(Reader)] static extern IntPtr OpenPackageFile(byte[] path);
    [DllImport(Reader)] static extern void ClosePackageFile(IntPtr file);
    [DllImport(Reader)] static extern void FreeAsset(IntPtr asset, int length);
    [DllImport(Reader)] static extern IntPtr DecryptFresh(IntPtr file, long pos, int size, out int length, byte[] salt, byte[] iv, byte[] mask, byte[] asset, int assetLength, int magic, int version, ref byte cancel);
    [DllImport(Reader)] static extern IntPtr InitReencryptionStream(IntPtr file, long pos, int size, byte[] salt, byte[] iv, byte[] asset, int assetLength, byte[] session, int keyLength, int magic, int version, ref byte cancel);
    [DllImport(Reader)] static extern int ReadReencryption(IntPtr stream, ref int pos, [Out] byte[] buffer, int count);
    [DllImport(Reader)] static extern void CloseReencryption(IntPtr stream);
    [DllImport(Fmod)] static extern int FMOD_System_Create(out IntPtr system, uint api);
    [DllImport(Fmod)] static extern int FMOD_System_SetOutput(IntPtr system, int output);
    [DllImport(Fmod)] static extern int FMOD_System_Init(IntPtr system, int channels, uint flags, IntPtr extra);
    [DllImport(Fmod)] static extern int FMOD_System_CreateSound(IntPtr system, byte[] file, uint mode, IntPtr info, out IntPtr sound);
    [DllImport(Fmod)] static extern int FMOD_Sound_GetNumSubSounds(IntPtr sound, out int count);
    [DllImport(Fmod)] static extern int FMOD_Sound_GetSubSound(IntPtr sound, int index, out IntPtr sub);
    [DllImport(Fmod)] static extern int FMOD_Sound_GetName(IntPtr sound, [Out] byte[] name, int length);
    [DllImport(Fmod)] static extern int FMOD_Sound_GetFormat(IntPtr sound, out int type, out int format, out int channels, out int bits);
    [DllImport(Fmod)] static extern int FMOD_Sound_GetDefaults(IntPtr sound, out float rate, IntPtr priority);
    [DllImport(Fmod)] static extern int FMOD_Sound_GetLength(IntPtr sound, out int length, uint unit);
    [DllImport(Fmod)] static extern int FMOD_Sound_Lock(IntPtr sound, int offset, int length, out IntPtr a, out IntPtr b, out int na, out int nb);
    [DllImport(Fmod)] static extern int FMOD_Sound_Unlock(IntPtr sound, IntPtr a, IntPtr b, int na, int nb);
    [DllImport(Fmod)] static extern int FMOD_Sound_Release(IntPtr sound);
    [DllImport(Fmod)] static extern int FMOD_System_Release(IntPtr system);
    static void Require(bool ok, string msg) { if (!ok) throw new InvalidDataException(msg); }
    static void Check(int result) { Require(result == 0, "FMOD read failed (" + result + ")."); }
    static byte[] Utf8(string s) { return Encoding.UTF8.GetBytes(s + "\0"); }
    static byte[] Take(BinaryReader r, int n) { var b=r.ReadBytes(n); Require(b.Length==n,"Truncated input.");return b; }
    static FileStream Verified(string path, string wanted) {
        var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, MiB, FileOptions.SequentialScan);
        try { using(var hash=SHA256.Create()) Require(BitConverter.ToString(hash.ComputeHash(f)).Replace("-","")==wanted,"Unsupported game file: "+Path.GetFileName(path)+".");f.Position=0; return f; }
        catch { f.Dispose(); throw; }
    }
    // Unity serialized file v22, little endian, stripped type tree. Read
    // TextAsset objects by type, since offsets change between platform builds.
    static byte[] Resource(FileStream f, byte[] selector) {
        var r = new BinaryReader(f);
        byte[] header = Take(r, 48);
        Require(header[8] == 0 && header[9] == 0 && header[10] == 0 &&
                header[11] == 22 && header[16] == 0, "Unsupported Unity resources format.");
        long dataStart = 0;
        for (int i = 32; i < 40; i++) dataStart = (dataStart << 8) | header[i];
        Require(dataStart >= 64 && dataStart <= f.Length, "Invalid resource directory.");
        while (r.ReadByte() != 0) Require(f.Position < 128, "Invalid Unity version.");
        r.ReadInt32(); // target platform
        Require(r.ReadByte() == 0, "Unsupported Unity resource type tree.");
        int typeCount = r.ReadInt32();
        Require(typeCount > 0 && typeCount <= 4096, "Invalid resource types.");
        var types = new int[typeCount];
        for (int i = 0; i < typeCount; i++) {
            types[i] = r.ReadInt32();
            // Stripped flag, script index, optional script ID, type hash.
            f.Position += types[i] == 114 ? 35 : 19;
        }
        int count = r.ReadInt32();
        f.Position = (f.Position + 3) & ~3L;
        Require(count > 0 && count <= 1000000 && f.Position + 24L * count <= dataStart,
                "Invalid resource object table.");
        long total = 0;
        using (var md = MD5.Create()) for (int i = 0; i < count; i++) {
            r.ReadInt64(); // object ID
            long relative = r.ReadInt64();
            uint size = r.ReadUInt32();
            int type = r.ReadInt32();
            Require(type >= 0 && type < typeCount, "Invalid resource object type.");
            if (types[type] != 49) continue;
            Require(relative >= 0 && relative <= f.Length - dataStart - size && size >= 8,
                    "Invalid text asset range.");
            long next = f.Position;
            long start = dataStart + relative;
            f.Position = start;
            int name = r.ReadInt32();
            Require(name >= 0 && name <= 65536, "Invalid text asset name.");
            f.Position += (name + 3) & ~3;
            int length = r.ReadInt32();
            Require(length >= 0 && f.Position + length <= start + size, "Invalid text asset size.");
            if (length <= 16 * MiB) {
                total += length;
                Require(total <= 256 * MiB, "Too much text asset data.");
                var bytes = Take(r, length);
                if (md.ComputeHash(bytes).SequenceEqual(selector)) return bytes;
            }
            f.Position = next;
        }
        throw new InvalidDataException("The song's Unity resource was not found.");
    }
#if NATIVE_LINUX
    // Only the libraries selected and approved in the desktop process
    // are copied to this private directory. Never search the game for code.
    static void BindLinux(string dir) {
        IntPtr reader = NativeLibrary.Load(Path.Combine(dir, "libAssetLoading.so"));
        IntPtr audio = IntPtr.Zero;
        NativeLibrary.SetDllImportResolver(typeof(StockReader).Assembly, (name, assembly, search) => {
            if (name == Reader) return reader;
            if (name != Fmod) throw new DllNotFoundException(name);
            if (audio == IntPtr.Zero) audio = NativeLibrary.Load(Path.Combine(dir, "libfmod.so"));
            return audio;
        });
    }
#endif
    static void StoreChart(IntPtr file, long pos, int stored, byte[] salt, byte[] idHash, byte[] asset, string dest) {
        byte cancel=0; int len;
        var pointer=DecryptFresh(file,pos,stored,out len,salt,idHash,idHash,asset,asset.Length,Magic,Version,ref cancel);
        Require(pointer!=IntPtr.Zero,"The game reader could not decode the chart.");
        try { Require(len>=56 && len<=stored,"Invalid decoded chart size."); var buf=new byte[len];Marshal.Copy(pointer,buf,0,len);
            Require(Encoding.ASCII.GetString(buf,0,4)=="STSG","Unsupported chart container."); File.WriteAllBytes(dest,buf);
        } finally { FreeAsset(pointer,len); }
    }
    static void StoreBank(IntPtr file, long pos, int stored, byte[] salt, byte[] idHash, byte[] asset, string dest) {
        byte cancel=0;
        var session=Utf8(Guid.NewGuid().ToString("N"));
        var stream=InitReencryptionStream(file,pos,stored,salt,idHash,asset,asset.Length,session,session.Length-1,Magic,Version,ref cancel);
        Require(stream!=IntPtr.Zero,"The game could not open the song's audio stream.");
        try { using(var f=new FileStream(dest,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
            byte[] buf=new byte[65536]; int cursor=0,n;
            do { n=ReadReencryption(stream,ref cursor,buf,buf.Length);
                Require(n>=0 && n<=buf.Length && f.Position+n<=stored,"Invalid bank stream size.");
                if(f.Position==0) Require(n>=60 && Encoding.ASCII.GetString(buf,0,4)=="FSB5","Unsupported bank header.");
                f.Write(buf,0,n);
            } while(n==buf.Length);
        }} finally {CloseReencryption(stream);}
    }
    static readonly string[] KnownStems = {"song","backing","guitar","bass","drums","vocals","countin","rhythm","keys","crowd"};
    static void DecodeBank(string bank, string dir) {
        IntPtr system,root;
        Check(FMOD_System_Create(out system,0x00020314));
        try { Check(FMOD_System_SetOutput(system,2)); Check(FMOD_System_Init(system,32,0,IntPtr.Zero));
            Check(FMOD_System_CreateSound(system,Utf8(bank),0x100,IntPtr.Zero,out root));
            try { int count;Check(FMOD_Sound_GetNumSubSounds(root,out count));Require(count>0 && count<=32,"Invalid FSB subsound count.");
                long total=0;int written=0;
                for(int j=0;j<count;j++){
                    IntPtr sub; Check(FMOD_Sound_GetSubSound(root,j,out sub)); var label=new byte[256]; Check(FMOD_Sound_GetName(sub,label,label.Length));
                    string name=Encoding.UTF8.GetString(label).TrimEnd('\0').ToLowerInvariant();
                    if(name=="count-in") name="countin";
                    if(!KnownStems.Contains(name) && !System.Text.RegularExpressions.Regex.IsMatch(name,@"^(drums|vocals)_\d{1,2}$")) continue;
                    int type,format,channels,bits,len;float rate;
                    Check(FMOD_Sound_GetFormat(sub,out type,out format,out channels,out bits));
                    Check(FMOD_Sound_GetDefaults(sub,out rate,IntPtr.Zero));Check(FMOD_Sound_GetLength(sub,out len,4));
                    Require((format==5 && bits==32 || format==2 && bits==16) && channels>=1 && channels<=8 && rate>=8000 && rate<=192000 && len>0 && len%(channels*(bits/8))==0,"Unsupported decoded stem format.");
                    int size=len/(bits/8)*2; total+=size+44;Require(total<=500L*MiB,"Decoded stems exceed the editor's memory limit.");
                    using(var w=new BinaryWriter(new FileStream(Path.Combine(dir,name+".wav"), FileMode.CreateNew, FileAccess.Write))){
                        w.Write(Encoding.ASCII.GetBytes("RIFF"));w.Write(size+36);w.Write(Encoding.ASCII.GetBytes("WAVEfmt "));w.Write(16);w.Write((short)1);w.Write((short)channels);w.Write((int)rate);w.Write((int)rate*channels*2);w.Write((short)(channels*2));w.Write((short)16);w.Write(Encoding.ASCII.GetBytes("data"));w.Write(size);
                        for(int offset=0;offset<len;){int chunk=Math.Min(65536,len-offset); IntPtr a,b; int na,nb;Check(FMOD_Sound_Lock(sub,offset,chunk,out a,out b,out na,out nb));
                            try{Require(na+nb==chunk && na>=0 && nb>=0,"Truncated PCM.");WritePcm(w,a,na,format);WritePcm(w,b,nb,format);}finally{Check(FMOD_Sound_Unlock(sub,a,b,na,nb));}offset+=chunk;}
                    }
                    written++;
                }
                Require(written>0,"No supported stem names in the audio bank.");
            } finally{FMOD_Sound_Release(root);}
        } finally{FMOD_System_Release(system);}
    }
    static void WritePcm(BinaryWriter w,IntPtr data,int n,int fmt) {
        if(n==0)return;
        if(fmt==2){var bytes=new byte[n];Marshal.Copy(data,bytes,0,n);w.Write(bytes);return;}
        var samples=new float[n/4];Marshal.Copy(data,samples,0,samples.Length);var pcm=new short[samples.Length];
        for(int j=0;j<pcm.Length;j++) pcm[j]=(short)(Math.Max(-1f,Math.Min(1f,samples[j]))*32767);
        var buf=new byte[pcm.Length*2];Buffer.BlockCopy(pcm,0,buf,0,buf.Length);w.Write(buf);
    }
    static int Main(string[] args){
        try {
            Require(args.Length==3,"Expected game data directory, song ID and empty output directory.");
            string data=Path.GetFullPath(args[0]), id=args[1],dir=Path.GetFullPath(args[2]);
            Require(Directory.Exists(dir) && !Directory.EnumerateFileSystemEntries(dir).Any(),"Output directory must be empty.");
            string pac=Path.Combine(data,"StreamingAssets","songs.pac");
#if NATIVE_LINUX
            using (var assets = File.OpenRead(Path.Combine(data, "resources.assets")))
            using (var pkg = File.OpenRead(pac)) {
#else
            string dll=Path.Combine(data,"Plugins","x86_64",Reader),fmod=Path.Combine(data,"Plugins","x86_64",Fmod);
            using(var reader=Verified(dll,"6EB71E4E42A419768D81BC1F44D7A8691B6E14AD4731FDCB11551E92C286424B"))
            using(var decoder=Verified(fmod,"F1B6D9A536759CC14481D47885A4901F447412AD7A3D2ADE2FCD9CB6F2085F70"))
            using(var assets=Verified(Path.Combine(data,"resources.assets"),"1AAEFE9C6446CD225451B44D1D008F92934F53842CDC27C95F6C588A9E56D145"))
            using(var pkg=Verified(pac,"3B2BC286445C928536A4CD5954E01DEAF2519367D57EBCE77067FF945CD89CC2")){
                Require(LoadLibraryEx(dll,IntPtr.Zero,0x800)!=IntPtr.Zero && LoadLibraryEx(fmod,IntPtr.Zero,0x800)!=IntPtr.Zero,"Game reader unavailable.");
#endif
                var r=new BinaryReader(pkg);Require(r.ReadInt32()==Magic && r.ReadInt32()==Version,"Unsupported package.");
                pkg.Position=40;pkg.Position=44L+r.ReadUInt32();int count=r.ReadInt32();Require(count>0 && count<=4096,"Invalid directory size.");
                for(int j=0;j<count;j++){
                    var name=Encoding.ASCII.GetString(Take(r,r.ReadByte()));var selector=Take(r,16);var chartSalt=Take(r,16);long chart=r.ReadInt64();int nc=r.ReadInt32();var audioSalt=Take(r,16);long audio=r.ReadInt64();int na=r.ReadInt32();
                    if(name!=id)continue;
                    Require(chart>=0 && nc>0 && nc<=64*MiB && audio>=chart+nc && na>0 && na<=256*MiB && audio+na<=pkg.Length,"Invalid song ranges.");
                    var asset=Resource(assets,selector);byte[] idHash;using(var md=MD5.Create())idHash=md.ComputeHash(Encoding.ASCII.GetBytes(id+Version.ToString(System.Globalization.CultureInfo.InvariantCulture)));
#if NATIVE_LINUX
                    BindLinux(Path.GetDirectoryName(dir));
#endif
                    var file=OpenPackageFile(Utf8(pac)); Require(file!=IntPtr.Zero,"Could not open package.");
                    try{StoreChart(file,chart,nc,chartSalt,idHash,asset,Path.Combine(dir,"song.dat"));
                        string bank=Path.Combine(dir,"audio.fsb");
                        try{StoreBank(file,audio,na,audioSalt,idHash,asset,bank);DecodeBank(bank,dir);}
                        catch(Exception e){foreach(string output in Directory.GetFiles(dir,"*.wav"))File.Delete(output);Console.Error.WriteLine("Opened chart only. "+e.Message);}
                        finally{if(File.Exists(bank))File.Delete(bank);}
                    }finally{ClosePackageFile(file);}return 0;
                }
                throw new InvalidDataException("Song ID missing from this installation.");
            }
        }catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
    }
}
