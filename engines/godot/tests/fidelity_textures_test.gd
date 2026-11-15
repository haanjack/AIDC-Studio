extends SceneTree
const Textures=preload("res://scripts/fidelity_textures.gd")
func _base(image:Image)->PackedByteArray:
	var copy:Image=image.duplicate();copy.clear_mipmaps();return copy.get_data()
func _initialize()->void:
	var checks:Dictionary={}
	var checker:=Image.create_empty(2,2,false,Image.FORMAT_RGBA8)
	checker.fill(Color.BLACK);checker.set_pixel(0,0,Color.WHITE);checker.set_pixel(1,1,Color.WHITE)
	var colour:Dictionary=Textures.build_image(checker,"srgb");var bytes:PackedByteArray=colour.image.get_data();var offset:int=colour.image.get_mipmap_offset(1)
	checks.linear_light_average=colour.ok and abs(int(bytes[offset])-188)<=1 and bytes[offset]==bytes[offset+1] and bytes[offset]==bytes[offset+2]
	checks.colour_base_exact=_base(colour.image)==checker.get_data();checks.full_pyramid=colour.image.get_mipmap_count()==1 and bytes.size()==20
	var orm:Dictionary=Textures.build_image(checker,"linear");bytes=orm.image.get_data();offset=orm.image.get_mipmap_offset(1)
	checks.data_average_linear=orm.ok and abs(int(bytes[offset])-128)<=1;checks.data_base_exact=_base(orm.image)==checker.get_data()
	var transparent:=Image.create_empty(2,2,false,Image.FORMAT_RGBA8);transparent.fill(Color(0,0,0,0));transparent.set_pixel(0,0,Color.WHITE)
	var alpha:Dictionary=Textures.build_image(transparent,"srgb");bytes=alpha.image.get_data();offset=alpha.image.get_mipmap_offset(1)
	checks.alpha_weighted_edges=bytes[offset]==255 and bytes[offset+1]==255 and bytes[offset+2]==255 and abs(int(bytes[offset+3])-64)<=1
	checks.alpha_base_exact=_base(alpha.image)==transparent.get_data()
	var normal:=Image.create_empty(2,2,false,Image.FORMAT_RGBA8)
	for y:int in 2:
		for x:int in 2:normal.set_pixel(x,y,Color(.8 if x==0 else .2,.5,.9,1))
	var normals:Dictionary=Textures.build_image(normal,"normal");bytes=normals.image.get_data();offset=normals.image.get_mipmap_offset(1)
	var direction:=Vector3(bytes[offset]/255.0*2-1,bytes[offset+1]/255.0*2-1,bytes[offset+2]/255.0*2-1)
	checks.normal_renormalized=absf(direction.length()-1)<.02 and direction.z>.99;checks.normal_base_exact=_base(normals.image)==normal.get_data()
	var rgb:Image=checker.duplicate();rgb.convert(Image.FORMAT_RGB8);var rgb_result:Dictionary=Textures.build_image(rgb,"srgb")
	checks.rgb_format_preserved=rgb_result.image.get_format()==Image.FORMAT_RGB8 and _base(rgb_result.image)==rgb.get_data()
	var odd:=Image.create_empty(3,5,false,Image.FORMAT_RGBA8);odd.fill(Color(.12,.35,.7,.6));var odd_result:Dictionary=Textures.build_image(odd,"srgb")
	checks.non_power_two=odd_result.ok and odd_result.image.get_mipmap_count()==2 and _base(odd_result.image)==odd.get_data()
	var authored:Dictionary=Textures.build_image(colour.image,"srgb")
	checks.authored_chain_retained=authored.ok and not authored.generated and authored.image.get_data()==colour.image.get_data()
	var single:=Image.create_empty(1,1,false,Image.FORMAT_RGBA8);single.fill(Color(.1,.2,.3,1));var single_result:Dictionary=Textures.build_image(single,"srgb")
	checks.single_pixel_retained=single_result.ok and not single_result.generated and single_result.image.get_data()==single.get_data()
	var began:int=Time.get_ticks_usec();var large:=Image.create_empty(1024,1024,false,Image.FORMAT_RGBA8);large.fill(Color(.12,.35,.7,1));var generated:Dictionary=Textures.build_image(large,"srgb")
	checks.large_complete=generated.ok and generated.image.get_mipmap_count()==10 and _base(generated.image)==large.get_data()
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);print(JSON.stringify({"passed":passed,"checks":checks,"colour_1mp_ms":(Time.get_ticks_usec()-began)/1000.0}));quit(0 if passed else 2)
