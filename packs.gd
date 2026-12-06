extends RefCounted

var path=""
var zip:ZIPReader
var entries=PackedStringArray()
var names={}
var last_error=""

func open(file:String) -> bool:
	path=file
	if file.get_extension().to_lower()=="zip":
		zip=ZIPReader.new()
		if zip.open(file)!=OK:
			last_error="ZIP 파일을 열 수 없습니다."
			return false
		for name in zip.get_files():
			var normalized=name.replace("\\","/").simplify_path().to_lower()
			if normalized.begins_with("__macosx/") or normalized.get_file().begins_with("._"):continue
			names[normalized]=name
			if normalized.ends_with(".adofai"):entries.append(name)
	else:
		if not FileAccess.file_exists(file):
			last_error="파일을 찾을 수 없습니다."
			return false
		if file.get_extension().to_lower() in ["adofai","json"]:entries.append(file)
	if entries.is_empty():last_error="파일에서 .adofai 채보를 찾지 못했습니다."
	return not entries.is_empty()

func raw(entry):
	var bytes=zip.read_file(entry) if zip else FileAccess.get_file_as_bytes(entry)
	if bytes.size()>1 and bytes[0]==255 and bytes[1]==254:return bytes.slice(2).get_string_from_utf16()
	if bytes.size()>1 and bytes[0]==254 and bytes[1]==255:
		bytes=bytes.slice(2)
		bytes.bswap16()
		return bytes.get_string_from_utf16()
	return bytes.get_string_from_utf8()

func asset(entry, name):
	var rel=str(name).replace("\\","/")
	if rel=="" or rel.is_absolute_path():return PackedByteArray()
	if zip:
		var wanted=entry.get_base_dir().path_join(rel).simplify_path().to_lower()
		if wanted not in names:
			var found=""
			for key in names:
				if key.get_file()==rel.get_file().to_lower():
					if found!="":return PackedByteArray()
					found=key
			wanted=found
		if wanted in names:return zip.read_file(names[wanted])
	else:
		var root=entry.get_base_dir()
		var file=root.path_join(rel).simplify_path()
		if file.begins_with(root+"/") and FileAccess.file_exists(file):return FileAccess.get_file_as_bytes(file)
	return PackedByteArray()

func decode_audio(entry,name):
	var data=asset(entry,name)
	if data.is_empty():return null
	match str(name).get_extension().to_lower():
		"ogg","oga":return AudioStreamOggVorbis.load_from_buffer(data)
		"wav":return AudioStreamWAV.load_from_buffer(data)
		"mp3":return AudioStreamMP3.load_from_buffer(data)
	return null

